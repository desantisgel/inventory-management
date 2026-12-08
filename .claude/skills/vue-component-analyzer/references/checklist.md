# Vue 3 optimization checklist

How to read the script's hits, plus the patterns only a human (or you) can spot.

## Contents
1. Verifying script hits
2. Performance patterns
3. Reuse patterns
4. When NOT to suggest a change

---

## 1. Verifying script hits

| Rule | Usually real when... | Usually a false positive when... |
|---|---|---|
| `v-for-missing-key` | always check: it is almost always real | the element is a `<template v-for>` with the key on its child |
| `v-for-index-key` | the list can be filtered, sorted, or have items inserted or removed, or rows hold local state or inputs | a static list that never changes order (still worth a low-priority note in this repo, because CLAUDE.md forbids it) |
| `v-for-with-v-if` | always real: Vue 3 evaluates v-if first, so the loop variable is undefined in it | – |
| `v-for-function-source` / `v-for-inline-transform` | the function filters or sorts a reactive collection | the function returns a constant |
| `template-method-call` | the method scans or derives from collections, or is called many times with the same arguments | pure formatters on one value (`formatDate(row.date)`), i18n `t()`, event handlers |
| `computed-mutates-source` | `.sort()`/`.reverse()` called on `x.value` or a prop directly | – |
| `computed-side-effect` | assigns refs, emits, fetches | – |
| `deep-watch` | the watched object is large or changes often | small config object |
| `missing-cleanup` | listener or interval is on `window`/`document` | listener added to an element that is removed with the component |
| `large-component` | the file mixes several distinct responsibilities | most of the lines are scoped CSS (check the style line count) |
| duplicated blocks | the same markup or logic with different data | boilerplate such as `<template>`/`<script setup>` openings or import lists |
| same function names | identical or near-identical bodies (check them) | generic names like `close` that each emit a different event |

## 2. Performance patterns

**Derived data belongs in `computed`, not in methods called from the template.**
A method runs on every re-render of the component. A computed caches its result until a dependency changes. This matters most when the method loops over arrays, and when it is called several times per render (once per v-for row, or in several places).
```js
// before: template calls getOrdersByStatus('pending') 4 times, each one filters
// after
const ordersByStatus = computed(() => Object.groupBy(orders.value, o => o.status))
```
For per-row derived values, precompute them in a computed that maps the list once (`rowsWithStatus`) instead of calling `getStatus(row)` per cell.

**Stable `:key`.** An index key makes Vue patch rows in place. After filtering or sorting, the DOM and component state attach to the wrong item, and the update costs more. Use a domain id (`sku`, `id`, `month`).

**`shallowRef` / `markRaw` for large read-only data.** `ref()` makes every nested object deeply reactive (proxies are created lazily on access, but iterating 1000s of rows still pays the cost). If an API response is replaced wholesale and never mutated in place, `shallowRef` is enough.

**Avoid deep watchers.** `{ deep: true }` traverses the whole object graph on every trigger. Watch a getter for the specific field instead: `watch(() => filters.value.warehouse, ...)`.

**Expensive watchers that only compute a value.** If a `watch` exists only to assign another ref, it should be a `computed`.

**`v-show` vs `v-if`.** Use `v-show` for content toggled often (tabs, dropdowns), and `v-if` for content rarely shown or heavy to mount (modals). Mention this only when there is a clear mismatch.

**`v-once` / `v-memo`.** For large static sub-trees, or long lists whose rows depend on few fields. Advanced: suggest only for lists with hundreds of rows.

**Lazy loading.** Large route views or rarely opened heavy modals can use `defineAsyncComponent` or `() => import()` in the router.

**Cleanup.** `addEventListener` on window, `setInterval`, or a manual subscription in `onMounted` needs a matching removal in `onUnmounted`. Otherwise it leaks memory and keeps firing handlers after the component is gone.

**Never mutate in a computed.** `items.value.sort()` sorts the source array in place, which triggers its dependents again and can cause infinite update loops. Use `[...items.value].sort()` or `items.value.toSorted()`.

## 3. Reuse patterns

**Base component with slots.** Several modals sharing an overlay, container, header with close button, Teleport, and Transition become one `BaseModal.vue`:
```vue
<BaseModal :open="isOpen" :title="title" @close="close">
  <template #default>...body...</template>
  <template #footer>...buttons...</template>
</BaseModal>
```
Look at what differs between the copies: those parts become props (simple values) or slots (markup). Moving the duplicated CSS (`.modal-overlay`, `.modal-header`, ...) into the base component is usually the largest line saving.

**Composables for stateful logic.** The same `ref` + `onMounted(fetch)` + loading and error handling, or the same filter-watch-reload loop repeated across views, becomes `useXxx()` returning refs:
```js
export function useApiData(fetcher, deps) {
  const data = ref([]), loading = ref(false), error = ref(null)
  const load = async () => { loading.value = true; try { data.value = await fetcher() } catch (e) { error.value = e } finally { loading.value = false } }
  watch(deps, load, { immediate: true })
  return { data, loading, error, reload: load }
}
```

**Plain utility modules for pure functions.** `formatDate`, `formatMoney`, `formatCurrency`, and `translateCategory` defined in many files belong in `src/utils/format.js`. Check that the bodies are actually equivalent, and call out any differences (they are often subtle bugs, such as different locales or decimal handling).

**Presentational components.** A repeated markup pattern with different data (stat cards, status badges, bar chart groups, table rows) becomes a small component with props. Good candidates have 3 or more uses.

**Icon component.** Repeated inline `<svg>` icons become an `<AppIcon name="close" />` with a map of paths. It is a modest saving, but it keeps templates readable.

**Shared CSS.** Selectors redefined in 3 or more files (`.card-header`, `.badge`, `.page-header`) belong in global styles (this repo: `App.vue` holds global styles) or in the base component's scoped style.

**Splitting large components.** Split along responsibility seams: each card or chart section of a dashboard becomes its own child component taking props. Data fetching stays in the parent or moves to a composable, and children stay presentational.

## 4. When NOT to suggest a change

- Micro-optimizations on small static lists (fewer than 20 items, rarely re-rendered). Say they are fine.
- Converting `setup()` to `<script setup>` purely for style. Mention it once as a consistency note, never as performance.
- Abstractions with only two near-copies that are likely to diverge. Note them, but recommend waiting.
- Anything that would change behavior or visuals without the user knowing.
