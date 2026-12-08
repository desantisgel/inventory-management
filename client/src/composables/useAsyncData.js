import { ref } from 'vue'

/**
 * Runs an async loader with stale-response protection.
 *
 * - `fetcher` performs the request(s) and returns the data (it must not write view state).
 * - `onSuccess(data)` applies the data; it is only called for the latest request.
 * - `errorMessage(err)` builds the text stored in `error` (defaults to err.message).
 *
 * Only the most recent `load()` call may write results, `error` or the busy flags, so an
 * older, slower response can never overwrite a newer one.
 *
 * State:
 * - initialLoading: true until the first successful load (use for the full-view "Loading...").
 * - refreshing: true while any request is in flight (use for a subtle inline indicator
 *   while the existing data stays visible).
 * - error: null at the start of every request; set only if the latest request fails.
 */
export function useAsyncData(fetcher, { onSuccess, errorMessage } = {}) {
  const initialLoading = ref(true)
  const refreshing = ref(false)
  const error = ref(null)

  let latestRequestId = 0

  const load = async () => {
    const requestId = ++latestRequestId
    error.value = null
    refreshing.value = true

    try {
      const data = await fetcher()
      if (requestId !== latestRequestId) return
      if (onSuccess) onSuccess(data)
      initialLoading.value = false
    } catch (err) {
      if (requestId !== latestRequestId) return
      error.value = errorMessage ? errorMessage(err) : (err && err.message) || String(err)
      console.error(err)
    } finally {
      if (requestId === latestRequestId) {
        refreshing.value = false
      }
    }
  }

  const retry = () => load()

  return {
    initialLoading,
    refreshing,
    error,
    load,
    retry
  }
}
