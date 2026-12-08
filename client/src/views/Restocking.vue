<template>
  <div class="restocking">
    <div class="page-header">
      <h2>{{ t('restocking.title') }}</h2>
      <p>{{ t('restocking.description') }}</p>
    </div>

    <div v-if="loading" class="loading">{{ t('common.loading') }}</div>
    <div v-else-if="error" class="error">{{ error }}</div>
    <div v-else>
      <div class="card budget-card">
        <div class="card-header">
          <h3 class="card-title">{{ t('restocking.budget.title') }}</h3>
        </div>
        <div class="budget-controls">
          <label class="budget-label" for="budget-slider">{{ t('restocking.budget.sliderLabel') }}</label>
          <div class="budget-row">
            <input
              id="budget-slider"
              class="budget-slider"
              type="range"
              min="0"
              :max="sliderMax"
              :step="sliderStep"
              :value="effectiveBudget"
              :disabled="sliderMax === 0"
              :style="{ '--fill': sliderFill + '%' }"
              :aria-valuetext="formatMoney(effectiveBudget)"
              @input="onSliderInput"
            />
            <div class="budget-input-group">
              <span class="budget-input-prefix" aria-hidden="true">$</span>
              <input
                id="budget-number"
                class="budget-input"
                type="number"
                min="0"
                :max="sliderMax"
                step="1"
                :value="effectiveBudget"
                :disabled="sliderMax === 0"
                :aria-label="t('restocking.budget.inputLabel')"
                @change="onNumberChange"
              />
            </div>
          </div>
          <div class="budget-scale">
            <span>{{ formatMoney(0, 0) }}</span>
            <span class="budget-hint">{{ t('restocking.budget.hint') }}</span>
            <span>{{ formatMoney(sliderMax, 0) }}</span>
          </div>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card info">
          <div class="stat-label">{{ t('restocking.stats.budget') }}</div>
          <div class="stat-value">{{ formatMoney(effectiveBudget) }}</div>
        </div>
        <div class="stat-card success">
          <div class="stat-label">{{ t('restocking.stats.recommendedTotal') }}</div>
          <div class="stat-value">{{ formatMoney(recommendedTotal) }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">{{ t('restocking.stats.remainingBudget') }}</div>
          <div class="stat-value">{{ formatMoney(remainingBudget) }}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">{{ t('restocking.stats.itemsToRestock') }}</div>
          <div class="stat-value">{{ recommendations.length }}</div>
        </div>
      </div>

      <div v-if="orderSuccess" class="success-panel" role="status">
        <div class="success-title">{{ t('restocking.success.title') }}</div>
        <dl class="success-details">
          <div>
            <dt>{{ t('restocking.success.orderNumber') }}</dt>
            <dd>{{ orderSuccess.order_number }}</dd>
          </div>
          <div>
            <dt>{{ t('restocking.success.total') }}</dt>
            <dd>{{ formatMoney(orderSuccess.total_cost) }}</dd>
          </div>
          <div>
            <dt>{{ t('restocking.success.leadTime') }}</dt>
            <dd>{{ t('restocking.days', { count: orderSuccess.lead_time_days }) }}</dd>
          </div>
          <div>
            <dt>{{ t('restocking.success.expectedDelivery') }}</dt>
            <dd>{{ formatDate(orderSuccess.expected_delivery) }}</dd>
          </div>
        </dl>
        <router-link to="/orders" class="success-link">{{ t('restocking.success.viewOrders') }}</router-link>
      </div>

      <div v-if="submitError" class="error" role="alert">{{ submitError }}</div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">{{ t('restocking.recommendations.title') }} ({{ recommendations.length }})</h3>
          <button
            type="button"
            class="place-order-btn"
            :disabled="recommendations.length === 0 || submitting || orderSuccess !== null"
            @click="placeOrder"
          >
            {{ submitting ? t('restocking.placingOrder') : t('restocking.placeOrder') }}
          </button>
        </div>

        <div v-if="candidates.length === 0" class="empty-state">{{ t('restocking.noCandidates') }}</div>
        <div v-else-if="recommendations.length === 0" class="empty-state">{{ t('restocking.empty') }}</div>
        <div v-else class="table-container">
          <table>
            <thead>
              <tr>
                <th>{{ t('restocking.table.sku') }}</th>
                <th>{{ t('restocking.table.item') }}</th>
                <th>{{ t('restocking.table.trend') }}</th>
                <th class="num">{{ t('restocking.table.quantity') }}</th>
                <th class="num">{{ t('restocking.table.unitCost') }}</th>
                <th class="num">{{ t('restocking.table.lineTotal') }}</th>
                <th class="num">{{ t('restocking.table.leadTime') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="rec in recommendations" :key="rec.item_sku">
                <td><strong>{{ rec.item_sku }}</strong></td>
                <td>{{ translateProductName(rec.item_name) }}</td>
                <td>
                  <span :class="['badge', rec.trend]">{{ trendLabel(rec.trend) }}</span>
                </td>
                <td class="num">
                  <template v-if="rec.quantity < rec.gap">
                    {{ t('restocking.table.partialQuantity', { qty: rec.quantity, gap: rec.gap }) }}
                  </template>
                  <template v-else>{{ rec.quantity }}</template>
                </td>
                <td class="num">{{ formatMoney(rec.unit_cost) }}</td>
                <td class="num"><strong>{{ formatMoney(rec.line_total) }}</strong></td>
                <td class="num">{{ t('restocking.days', { count: rec.lead_time_days }) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, computed, watch, onMounted } from 'vue'
import { api } from '../api'
import { useI18n } from '../composables/useI18n'
import { formatCurrencyWithDecimals } from '../utils/currency'

const TREND_PRIORITY = { increasing: 0, stable: 1, decreasing: 2 }

const toCents = (value) => Math.round(Number(value) * 100)

export default {
  name: 'Restocking',
  setup() {
    const { t, currentLocale, currentCurrency, translateProductName } = useI18n()

    const loading = ref(true)
    const error = ref(null)
    const forecasts = ref([])
    const budget = ref(0)

    const submitting = ref(false)
    const submitError = ref(null)
    const orderSuccess = ref(null)

    // Amounts are held in USD; conversion happens only for display.
    const formatMoney = (amount, decimals = 2) => {
      const value = Number.isFinite(Number(amount)) ? Number(amount) : 0
      return formatCurrencyWithDecimals(value, currentCurrency.value, decimals)
    }

    const formatDate = (dateString) => {
      const date = new Date(dateString)
      if (isNaN(date.getTime())) return '-'
      const locale = currentLocale.value === 'ja' ? 'ja-JP' : 'en-US'
      return date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
    }

    const trendLabel = (trend) => {
      return TREND_PRIORITY[trend] !== undefined ? t(`trends.${trend}`) : trend
    }

    // Items whose forecast exceeds current demand, most urgent first
    const candidates = computed(() => {
      return forecasts.value
        .map(f => ({ ...f, gap: Number(f.forecasted_demand) - Number(f.current_demand) }))
        .filter(f => f.gap > 0 && Number(f.unit_cost) > 0)
        .sort((a, b) => {
          const pa = TREND_PRIORITY[a.trend] ?? 3
          const pb = TREND_PRIORITY[b.trend] ?? 3
          if (pa !== pb) return pa - pb
          if (a.gap !== b.gap) return b.gap - a.gap
          return a.item_sku.localeCompare(b.item_sku)
        })
    })

    const totalGapCostCents = computed(() => {
      return candidates.value.reduce((sum, c) => sum + c.gap * toCents(c.unit_cost), 0)
    })

    const sliderMax = computed(() => Math.ceil(totalGapCostCents.value / 100 / 500) * 500)
    const sliderStep = computed(() => {
      if (sliderMax.value === 0) return 1
      return sliderMax.value >= 2500 ? 500 : 100
    })

    const effectiveBudget = computed(() => {
      const value = Number(budget.value)
      if (!Number.isFinite(value)) return 0
      return Math.min(Math.max(Math.round(value * 100) / 100, 0), sliderMax.value)
    })

    const sliderFill = computed(() => {
      return sliderMax.value > 0 ? (effectiveBudget.value / sliderMax.value) * 100 : 0
    })

    // Greedy allocation, computed in integer cents to avoid float drift
    const allocation = computed(() => {
      let remainingCents = toCents(effectiveBudget.value)
      const items = []
      let totalCents = 0

      for (const c of candidates.value) {
        const unitCents = toCents(c.unit_cost)
        const quantity = Math.min(c.gap, Math.floor(remainingCents / unitCents))
        if (quantity <= 0) continue
        const lineCents = quantity * unitCents
        remainingCents -= lineCents
        totalCents += lineCents
        items.push({
          item_sku: c.item_sku,
          item_name: c.item_name,
          trend: c.trend,
          gap: c.gap,
          quantity,
          unit_cost: c.unit_cost,
          line_total: lineCents / 100,
          lead_time_days: c.lead_time_days
        })
      }

      return { items, total: totalCents / 100, remaining: remainingCents / 100 }
    })

    const recommendations = computed(() => allocation.value.items)
    const recommendedTotal = computed(() => allocation.value.total)
    const remainingBudget = computed(() => allocation.value.remaining)

    const onSliderInput = (event) => {
      budget.value = Number(event.target.value)
    }

    const onNumberChange = (event) => {
      const value = parseFloat(event.target.value)
      budget.value = Number.isFinite(value) ? value : 0
      // Re-sync the field if the value was clamped or invalid
      event.target.value = effectiveBudget.value
    }

    const loadForecasts = async () => {
      try {
        loading.value = true
        error.value = null
        forecasts.value = await api.getDemandForecasts()
        const step = sliderStep.value
        budget.value = Math.round((sliderMax.value * 0.5) / step) * step
      } catch (err) {
        error.value = t('restocking.loadError') + ': ' + err.message
        console.error('Failed to load demand forecasts:', err)
      } finally {
        loading.value = false
      }
    }

    // After a successful order the button stays disabled until the budget changes,
    // so a double click cannot submit the same order twice.
    watch(budget, () => {
      orderSuccess.value = null
    })

    const placeOrder = async () => {
      if (recommendations.value.length === 0 || submitting.value || orderSuccess.value) return
      submitting.value = true
      submitError.value = null
      orderSuccess.value = null
      try {
        orderSuccess.value = await api.createRestockOrder({
          budget: effectiveBudget.value,
          items: recommendations.value.map(r => ({
            item_sku: r.item_sku,
            item_name: r.item_name,
            quantity: r.quantity,
            unit_cost: r.unit_cost
          }))
        })
      } catch (err) {
        const detail = err.response?.data?.detail
        submitError.value = typeof detail === 'string' ? detail : t('restocking.submitError')
        console.error('Failed to place restock order:', err)
      } finally {
        submitting.value = false
      }
    }

    onMounted(loadForecasts)

    return {
      t,
      loading,
      error,
      candidates,
      sliderMax,
      sliderStep,
      sliderFill,
      effectiveBudget,
      recommendations,
      recommendedTotal,
      remainingBudget,
      submitting,
      submitError,
      orderSuccess,
      formatMoney,
      formatDate,
      trendLabel,
      translateProductName,
      onSliderInput,
      onNumberChange,
      placeOrder
    }
  }
}
</script>

<style scoped>
.budget-controls {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.budget-label {
  font-size: 0.875rem;
  font-weight: 600;
  color: #334155;
}

.budget-row {
  display: flex;
  align-items: center;
  gap: 1.5rem;
}

.budget-slider {
  --fill: 50%;
  flex: 1;
  height: 24px;
  background: transparent;
  cursor: pointer;
  -webkit-appearance: none;
  appearance: none;
}

.budget-slider:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.budget-slider::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 3px;
  background: linear-gradient(to right, #0f172a 0%, #0f172a var(--fill), #e2e8f0 var(--fill), #e2e8f0 100%);
}

.budget-slider::-moz-range-track {
  height: 6px;
  border-radius: 3px;
  background: #e2e8f0;
}

.budget-slider::-moz-range-progress {
  height: 6px;
  border-radius: 3px;
  background: #0f172a;
}

.budget-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 20px;
  height: 20px;
  margin-top: -7px;
  border-radius: 50%;
  background: #ffffff;
  border: 2px solid #0f172a;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.25);
  transition: box-shadow 0.15s ease;
}

.budget-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ffffff;
  border: 2px solid #0f172a;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.25);
}

.budget-slider:focus-visible {
  outline: none;
}

.budget-slider:focus-visible::-webkit-slider-thumb {
  box-shadow: 0 0 0 4px rgba(100, 116, 139, 0.35);
}

.budget-slider:focus-visible::-moz-range-thumb {
  box-shadow: 0 0 0 4px rgba(100, 116, 139, 0.35);
}

.budget-input-group {
  display: flex;
  align-items: center;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #ffffff;
  padding: 0 0.625rem;
}

.budget-input-group:focus-within {
  border-color: #64748b;
  box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.2);
}

.budget-input-prefix {
  color: #64748b;
  font-size: 0.938rem;
}

.budget-input {
  width: 7rem;
  border: none;
  outline: none;
  padding: 0.5rem 0.25rem;
  font-size: 0.938rem;
  font-weight: 600;
  color: #0f172a;
  background: transparent;
  text-align: right;
}

.budget-scale {
  display: flex;
  justify-content: space-between;
  font-size: 0.813rem;
  color: #64748b;
}

.budget-hint {
  color: #94a3b8;
}

.success-panel {
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  border-radius: 10px;
  padding: 1.25rem;
  margin-bottom: 1.25rem;
  color: #065f46;
}

.success-title {
  font-size: 1rem;
  font-weight: 700;
  margin-bottom: 0.75rem;
}

.success-details {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 1rem;
  margin-bottom: 0.875rem;
}

.success-details dt {
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #047857;
  margin-bottom: 0.25rem;
}

.success-details dd {
  font-size: 1rem;
  font-weight: 600;
  color: #064e3b;
}

.success-link {
  font-size: 0.875rem;
  font-weight: 600;
  color: #065f46;
  text-decoration: underline;
}

.success-link:hover {
  color: #064e3b;
}

.place-order-btn {
  background: #0f172a;
  color: #ffffff;
  border: 1px solid #0f172a;
  border-radius: 6px;
  padding: 0.5rem 1.25rem;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.place-order-btn:hover:not(:disabled) {
  background: #1e293b;
}

.place-order-btn:focus-visible {
  outline: 2px solid #64748b;
  outline-offset: 2px;
}

.place-order-btn:disabled {
  background: #e2e8f0;
  border-color: #e2e8f0;
  color: #94a3b8;
  cursor: not-allowed;
}

.empty-state {
  text-align: center;
  padding: 2rem;
  color: #64748b;
  font-size: 0.938rem;
}

th.num,
td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 640px) {
  .budget-row {
    flex-direction: column;
    align-items: stretch;
    gap: 0.75rem;
  }
}
</style>
