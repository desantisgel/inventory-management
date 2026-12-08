<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="isOpen && backlogItem" class="modal-overlay" @click="close">
        <div class="modal-container" @click.stop>
          <div class="modal-header">
            <h3 class="modal-title">
              {{ isViewMode ? t('purchaseOrder.viewTitle') : t('purchaseOrder.createTitle') }}
            </h3>
            <button class="close-button" :aria-label="t('common.close')" @click="close">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path d="M15 5L5 15M5 5L15 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
              </svg>
            </button>
          </div>

          <div class="modal-body">
            <div class="item-header">
              <div>
                <h4 class="item-name">{{ translateProductName(backlogItem.item_name) }}</h4>
                <div class="item-sku">{{ t('purchaseOrder.sku') }}: {{ backlogItem.item_sku }}</div>
              </div>
              <span :class="['priority-badge', backlogItem.priority]">
                {{ t('purchaseOrder.priorityLabel', { priority: translatePriority(backlogItem.priority) }) }}
              </span>
            </div>

            <div class="info-grid">
              <div class="info-item">
                <div class="info-label">{{ t('purchaseOrder.orderId') }}</div>
                <div class="info-value mono">{{ backlogItem.order_id }}</div>
              </div>
              <div class="info-item">
                <div class="info-label">{{ t('purchaseOrder.quantityNeeded') }}</div>
                <div class="info-value">{{ backlogItem.quantity_needed }}</div>
              </div>
              <div class="info-item">
                <div class="info-label">{{ t('purchaseOrder.quantityAvailable') }}</div>
                <div class="info-value">{{ backlogItem.quantity_available }}</div>
              </div>
              <div class="info-item">
                <div class="info-label">{{ t('purchaseOrder.shortage') }}</div>
                <div class="info-value danger">{{ shortage }}</div>
              </div>
            </div>

            <div class="section-divider"></div>

            <!-- View mode -->
            <template v-if="isViewMode">
              <div v-if="loading" class="state-message">{{ t('common.loading') }}</div>
              <div v-else-if="error" class="error-message" role="alert">{{ error }}</div>
              <div v-else-if="existingPO" class="info-grid">
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.poNumber') }}</div>
                  <div class="info-value mono">{{ existingPO.id }}</div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.status') }}</div>
                  <div class="info-value">
                    <span class="badge">{{ existingPO.status }}</span>
                  </div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.supplier') }}</div>
                  <div class="info-value">{{ existingPO.supplier_name }}</div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.quantity') }}</div>
                  <div class="info-value">{{ existingPO.quantity }}</div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.unitCost') }}</div>
                  <div class="info-value">{{ formatMoney(existingPO.unit_cost, 2) }}</div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.totalCost') }}</div>
                  <div class="info-value">
                    <strong>{{ formatMoney(existingPO.quantity * existingPO.unit_cost) }}</strong>
                  </div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.expectedDelivery') }}</div>
                  <div class="info-value">{{ formatDate(existingPO.expected_delivery_date) }}</div>
                </div>
                <div class="info-item">
                  <div class="info-label">{{ t('purchaseOrder.createdDate') }}</div>
                  <div class="info-value">{{ formatDate(existingPO.created_date) }}</div>
                </div>
                <div v-if="existingPO.notes" class="info-item full-row">
                  <div class="info-label">{{ t('purchaseOrder.notes') }}</div>
                  <div class="info-value">{{ existingPO.notes }}</div>
                </div>
              </div>
            </template>

            <!-- Create mode -->
            <form v-else id="po-form" class="po-form" @submit.prevent="submit">
              <div class="form-field full-row">
                <label for="po-supplier">{{ t('purchaseOrder.supplier') }}</label>
                <input
                  id="po-supplier"
                  v-model.trim="form.supplier_name"
                  type="text"
                  required
                  maxlength="120"
                  :disabled="submitting"
                />
              </div>
              <div class="form-field">
                <label for="po-quantity">{{ t('purchaseOrder.quantity') }}</label>
                <input
                  id="po-quantity"
                  v-model.number="form.quantity"
                  type="number"
                  min="1"
                  step="1"
                  required
                  :disabled="submitting"
                />
              </div>
              <div class="form-field">
                <label for="po-unit-cost">{{ t('purchaseOrder.unitCostUsd') }}</label>
                <input
                  id="po-unit-cost"
                  v-model.number="form.unit_cost"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  :disabled="submitting"
                />
              </div>
              <div class="form-field">
                <label for="po-delivery">{{ t('purchaseOrder.expectedDelivery') }}</label>
                <input
                  id="po-delivery"
                  v-model="form.expected_delivery_date"
                  type="date"
                  :min="today"
                  required
                  :disabled="submitting"
                />
              </div>
              <div class="form-field">
                <label>{{ t('purchaseOrder.totalCost') }}</label>
                <div class="total-value">{{ formatMoney(formTotal) }}</div>
              </div>
              <div class="form-field full-row">
                <label for="po-notes">{{ t('purchaseOrder.notes') }}</label>
                <textarea
                  id="po-notes"
                  v-model="form.notes"
                  rows="3"
                  maxlength="500"
                  :disabled="submitting"
                ></textarea>
              </div>
              <div v-if="error" class="error-message full-row" role="alert">{{ error }}</div>
            </form>
          </div>

          <div class="modal-footer">
            <button type="button" class="btn-secondary" @click="close">{{ t('common.close') }}</button>
            <button
              v-if="!isViewMode"
              type="submit"
              form="po-form"
              class="btn-primary"
              :disabled="submitting || !canSubmit"
            >
              {{ submitting ? t('purchaseOrder.submitting') : t('purchaseOrder.submit') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { api } from '../api'
import { useI18n } from '../composables/useI18n'
import { formatCurrency, formatCurrencyWithDecimals } from '../utils/currency'

const props = defineProps({
  isOpen: {
    type: Boolean,
    default: false
  },
  backlogItem: {
    type: Object,
    default: null
  },
  mode: {
    type: String,
    default: 'create',
    validator: (value) => ['create', 'view'].includes(value)
  }
})

const emit = defineEmits(['close', 'po-created'])

const { t, currentLocale, currentCurrency, translateProductName } = useI18n()

const loading = ref(false)
const submitting = ref(false)
const error = ref(null)
const existingPO = ref(null)

const emptyForm = () => ({
  supplier_name: '',
  quantity: 1,
  unit_cost: null,
  expected_delivery_date: '',
  notes: ''
})
const form = ref(emptyForm())

const isViewMode = computed(() => props.mode === 'view')

const shortage = computed(() => {
  if (!props.backlogItem) return 0
  return Math.max(0, props.backlogItem.quantity_needed - props.backlogItem.quantity_available)
})

const today = computed(() => {
  const d = new Date()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
})

const formTotal = computed(() => {
  const qty = Number(form.value.quantity)
  const cost = Number(form.value.unit_cost)
  if (!Number.isFinite(qty) || !Number.isFinite(cost)) return 0
  return qty * cost
})

const canSubmit = computed(() => {
  const f = form.value
  return (
    f.supplier_name.length > 0 &&
    Number.isInteger(f.quantity) && f.quantity > 0 &&
    typeof f.unit_cost === 'number' && Number.isFinite(f.unit_cost) && f.unit_cost >= 0 &&
    !!f.expected_delivery_date
  )
})

const priorityKeys = ['high', 'medium', 'low']
const translatePriority = (priority) => {
  return priorityKeys.includes(priority) ? t(`priority.${priority}`) : priority
}

const formatMoney = (amount, decimals = 0) => {
  const value = Number(amount)
  if (!Number.isFinite(value)) return '-'
  return decimals > 0
    ? formatCurrencyWithDecimals(value, currentCurrency.value, decimals)
    : formatCurrency(value, currentCurrency.value)
}

const formatDate = (dateString) => {
  if (!dateString) return t('purchaseOrder.notAvailable')
  const date = new Date(dateString)
  if (isNaN(date.getTime())) return dateString
  const locale = currentLocale.value === 'ja' ? 'ja-JP' : 'en-US'
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })
}

const errorMessage = (err, fallbackKey) => {
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string') return detail
  return t(fallbackKey)
}

const loadExistingPO = async () => {
  const item = props.backlogItem
  if (!item) return
  if (item.purchase_order) {
    existingPO.value = item.purchase_order
    return
  }
  loading.value = true
  try {
    existingPO.value = await api.getPurchaseOrderByBacklogItem(item.id)
  } catch (err) {
    console.error('Failed to load purchase order:', err)
    error.value = errorMessage(err, 'purchaseOrder.loadError')
  } finally {
    loading.value = false
  }
}

const submit = async () => {
  if (submitting.value || !canSubmit.value) return
  submitting.value = true
  error.value = null
  try {
    const payload = {
      backlog_item_id: props.backlogItem.id,
      supplier_name: form.value.supplier_name,
      quantity: form.value.quantity,
      unit_cost: form.value.unit_cost,
      expected_delivery_date: form.value.expected_delivery_date,
      notes: form.value.notes.trim() || null
    }
    const created = await api.createPurchaseOrder(payload)
    emit('po-created', created)
  } catch (err) {
    console.error('Failed to create purchase order:', err)
    error.value = errorMessage(err, 'purchaseOrder.createError')
  } finally {
    submitting.value = false
  }
}

const close = () => {
  emit('close')
}

// Reset state each time the modal opens
watch(
  () => [props.isOpen, props.backlogItem, props.mode],
  ([open]) => {
    if (!open || !props.backlogItem) return
    error.value = null
    existingPO.value = null
    loading.value = false
    submitting.value = false
    form.value = { ...emptyForm(), quantity: Math.max(1, shortage.value) }
    if (isViewMode.value) loadExistingPO()
  },
  { immediate: true }
)
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
  padding: 1rem;
}

.modal-container {
  background: white;
  border-radius: 12px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.15);
  max-width: 700px;
  width: 100%;
  max-height: 90vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.5rem;
  border-bottom: 1px solid #e2e8f0;
}

.modal-title {
  font-size: 1.25rem;
  font-weight: 700;
  color: #0f172a;
  letter-spacing: -0.025em;
}

.close-button {
  background: none;
  border: none;
  color: #64748b;
  cursor: pointer;
  padding: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  transition: all 0.15s ease;
}

.close-button:hover {
  background: #f1f5f9;
  color: #0f172a;
}

.modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 2rem;
}

.item-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.item-name {
  font-size: 1.25rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0 0 0.25rem 0;
}

.item-sku {
  font-size: 0.875rem;
  color: #64748b;
  font-family: 'Monaco', 'Courier New', monospace;
}

.priority-badge {
  padding: 0.375rem 0.75rem;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.025em;
  flex-shrink: 0;
}

.priority-badge.high {
  background: #fecaca;
  color: #991b1b;
}

.priority-badge.medium {
  background: #fed7aa;
  color: #92400e;
}

.priority-badge.low {
  background: #dbeafe;
  color: #1e40af;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 1.25rem;
}

.info-item {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.info-label,
.form-field label {
  font-size: 0.813rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
}

.info-value {
  font-size: 0.938rem;
  color: #0f172a;
  font-weight: 500;
}

.info-value.mono {
  font-family: 'Monaco', 'Courier New', monospace;
  color: #2563eb;
}

.info-value.danger {
  color: #dc2626;
  font-weight: 700;
}

.badge {
  display: inline-block;
  padding: 0.25rem 0.625rem;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  background: #dbeafe;
  color: #1e40af;
  text-transform: capitalize;
}

.section-divider {
  border-top: 1px solid #e2e8f0;
  margin: 1.5rem 0;
}

.full-row {
  grid-column: 1 / -1;
}

.po-form {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 1.25rem;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.form-field input,
.form-field textarea {
  padding: 0.625rem 0.75rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  font-size: 0.938rem;
  font-family: inherit;
  color: #0f172a;
  background: white;
}

.form-field input:focus,
.form-field textarea:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
}

.form-field input:disabled,
.form-field textarea:disabled {
  background: #f1f5f9;
  color: #64748b;
}

.form-field textarea {
  resize: vertical;
}

.total-value {
  padding: 0.625rem 0;
  font-size: 1.125rem;
  font-weight: 700;
  color: #0f172a;
}

.state-message {
  color: #64748b;
  text-align: center;
  padding: 1rem 0;
}

.error-message {
  padding: 0.75rem 1rem;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 8px;
  color: #991b1b;
  font-size: 0.875rem;
}

.modal-footer {
  padding: 1.5rem;
  border-top: 1px solid #e2e8f0;
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
}

.btn-secondary,
.btn-primary {
  padding: 0.625rem 1.25rem;
  border-radius: 8px;
  font-weight: 500;
  font-size: 0.875rem;
  cursor: pointer;
  transition: all 0.15s ease;
  font-family: inherit;
}

.btn-secondary {
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  color: #334155;
}

.btn-secondary:hover {
  background: #e2e8f0;
  border-color: #cbd5e1;
}

.btn-primary {
  background: #0f172a;
  border: 1px solid #0f172a;
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: #1e293b;
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (max-width: 560px) {
  .po-form {
    grid-template-columns: 1fr;
  }
}

/* Modal transition animations */
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-active .modal-container,
.modal-leave-active .modal-container {
  transition: transform 0.2s ease;
}

.modal-enter-from .modal-container,
.modal-leave-to .modal-container {
  transform: scale(0.95);
}
</style>
