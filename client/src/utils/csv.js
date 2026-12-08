// Generic CSV helpers (RFC 4180) with spreadsheet formula-injection protection.

const BOM = '﻿'
const EOL = '\r\n'
const FORMULA_TRIGGER = /^[=+\-@\t\r]/

// Neutralize cells that a spreadsheet could interpret as a formula.
const neutralize = (text) => (FORMULA_TRIGGER.test(text) ? `'${text}` : text)

// Quote fields containing comma, double quote, CR or LF; double internal quotes.
const escapeField = (text) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)

/**
 * Build a CSV string (UTF-8 BOM + CRLF line endings).
 *
 * @param {string[]} headers - Column headers.
 * @param {Array<Array<string|number|null|undefined>>} rows - Row values.
 * @param {Object} [options]
 * @param {number[]} [options.rawColumns] - Indexes of columns holding machine-readable
 *   values (numbers) that must not get formula neutralization (e.g. negative numbers).
 *   Cells of type `number` are always treated as raw.
 * @returns {string}
 */
export function toCsv(headers, rows, { rawColumns = [] } = {}) {
  const raw = new Set(rawColumns)

  // Headers are always text: neutralize first, then escape.
  const formatHeader = (header) => escapeField(neutralize(String(header ?? '')))

  const formatCell = (value, columnIndex) => {
    if (value === null || value === undefined) return ''
    const text = String(value)
    // Raw (no neutralization) only for genuinely numeric text, so e.g. '=1+1' in a raw column is still neutralized.
    const isRaw = (typeof value === 'number' || raw.has(columnIndex)) && /^-?\d+(\.\d+)?$/.test(text)
    return escapeField(isRaw ? text : neutralize(text))
  }

  const lines = [headers.map(formatHeader), ...rows.map((row) => row.map(formatCell))].map((cells) => cells.join(','))

  return BOM + lines.join(EOL) + EOL
}

/**
 * Trigger a browser download of a CSV string.
 *
 * @param {string} filename
 * @param {string} content - Full CSV content (e.g. output of toCsv).
 */
export function downloadCsv(filename, content) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // Delay revocation so slower browsers have time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
