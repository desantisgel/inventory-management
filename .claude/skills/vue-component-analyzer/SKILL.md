---
name: vue-component-analyzer
description: Analyze Vue 3 single-file components (.vue) for performance problems and code-reuse opportunities, and produce a prioritized report with file:line references and concrete before/after suggestions. Use this whenever the user asks to review, audit, analyze, or "look at" Vue components or views for performance, re-renders, reactivity issues, slowness, component size, duplication, refactoring candidates, composables to extract, or shared components to create, even if they only say things like "is Dashboard.vue too big?", "why is this page slow", "what can we reuse between these modals", or "clean up the frontend". Report-only: it does not modify code.
---

# Vue Component Analyzer

Produce an evidence-based optimization report for Vue 3 components. Do not edit any file. The user wants a report they can decide on. Fixes come later, and in this repo any significant .vue change is delegated to the `vue-expert` subagent.

The work has two halves. A bundled script collects objective facts quickly and the same way every time (sizes, v-for keys, duplicated blocks across files). You then do what the script cannot: read the code, discard false positives, judge real-world impact, and design the refactor. The report's value comes from that second half. A list of raw script hits is not a report.

## Workflow

### 1. Determine scope

- If the user named files or folders, analyze exactly those.
- If they named nothing, analyze `client/src` (or the project's main Vue source folder).
- For reuse questions about specific components ("these modals"), include all of them, because duplication only shows up across files.

### 2. Run the static analyzer

```bash
node .claude/skills/vue-component-analyzer/scripts/analyze.mjs <paths...>
```

This prints a markdown summary: a metrics table per component, candidate findings with severity and line, and cross-file sections (duplicated line blocks, functions with the same name defined in several files, CSS selectors redefined in 3 or more files). Add `--json` for the full data, or `--min-dup 4` to catch smaller duplicated blocks.

Treat every hit as a lead, not a conclusion. The script uses heuristics with no real parser, so it over-reports in predictable ways. See the verification notes in `references/checklist.md`.

### 3. Verify and deepen by reading the code

Open each file with medium or high hits, plus the largest components, and check:

- **Is the hit real?** Example: `template-method-call` on `formatCurrency(x)` inside a v-for row is a cheap pure formatter, so leave it. `getForecastsByTrend('x')` called 9 times, each one filtering an array, is a real cost. Drop false positives silently.
- **How much does it matter?** Consider the data size (a 5-item list or a 2000-row table), how often it re-renders (does a filter change trigger it?), and whether it sits on a hot path.
- **What the script cannot see.** Use `references/checklist.md` for the judgment-based patterns: props drilling, components mixing data fetching with presentation, missing `shallowRef` for large read-only datasets, expensive work in watchers, logic that should be a composable, CSS that belongs in a shared stylesheet.
- **For reuse,** open the files listed in a duplicated block side by side and work out what varies between them (title, fields, footer buttons). That variation becomes the props and slots of the shared component or the parameters of the composable. A reuse suggestion without a proposed API is too vague to act on.

Read `references/checklist.md` before this step the first time in a session. It is short, and it explains why each pattern matters.

### 4. Write the report

Write in the user's language. Use this structure:

```markdown
# Vue component analysis: <scope>

## Summary
2-4 sentences: overall state, the biggest wins, and a rough estimate of effort.

## Metrics
<the script's metrics table, trimmed to the analyzed files>

## Performance findings
### P1. <short title>, [High|Medium|Low] impact
- **Where:** `path/File.vue:LINE` (list every location)
- **Problem:** what happens at runtime and why it costs something
- **Fix:**
  ```vue
  <!-- before -->
  ...
  <!-- after -->
  ...
  ```

## Code reuse opportunities
### R1. <shared component / composable / utility name>
- **Duplicated in:** files plus approximate duplicated lines
- **Proposed API:** props/slots/emits, or the composable signature
- **Sketch:** a short code example
- **Estimated savings:** about N lines, number of files touched

## Maintainability notes
Lower-priority items: oversized components to split, API style inconsistencies, inline SVG icons, and similar. Keep these brief.

## Suggested order of work
A numbered list that balances impact against effort and risk. Quick wins go first.
```

Guidelines for the report:
- Rank by real impact, not by the script's severity. A missing key on a list that reorders outranks a 1300-line file.
- Group the same issue across many files into one finding with several locations. Don't repeat it per file.
- Every finding needs a `file:line` and a concrete fix. If you can't name the fix, leave the finding out.
- Keep before/after snippets minimal: only the lines that change.
- Point out what is already good when it is relevant (for example "keys are consistently stable except in Reports.vue"). It helps the user trust the rest.
- Respect project conventions. Read CLAUDE.md if present (this repo: unique `:key` with `sku`/`id`/`month`, never `index`; raw data in refs, derived data in computed; no emojis in the UI; custom SVG charts).
- If the user asks for the report saved to a file, write it as markdown where they ask (default `docs/vue-analysis.md`). Otherwise return it in the chat.

End the report by offering to implement selected items. In this repo, implementing them means delegating to `vue-expert`.
