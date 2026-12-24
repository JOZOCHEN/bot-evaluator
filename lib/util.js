import { createHash } from 'node:crypto'

export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function clone(value) {
  try { return structuredClone(value) } catch { return value }
}

export function hashText(text) {
  return createHash('sha256').update(String(text ?? '')).digest('hex')
}

export function toIso(value) {
  if (!Number.isFinite(value)) return null
  try { return new Date(value).toISOString() } catch { return null }
}

export function daysBetween(from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return null
  return (to - from) / 86400000
}

export function mean(values) {
  const list = values.filter(Number.isFinite)
  if (list.length === 0) return null
  return list.reduce((sum, value) => sum + value, 0) / list.length
}

export function median(values) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (list.length === 0) return null
  const mid = Math.floor(list.length / 2)
  return list.length % 2 === 0 ? (list[mid - 1] + list[mid]) / 2 : list[mid]
}

export function safeNumber(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback
}

export function normalizeEnum(value, map, fallback = null) {
  if (typeof value !== 'string') return fallback
  const key = value.trim().toLowerCase()
  return map[key] ?? fallback
}

export function round(value, digits = 6) {
  if (!Number.isFinite(value)) return null
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export function limitText(text, max = 160) {
  const value = String(text ?? '')
  return value.length <= max ? value : value.slice(0, max)
}

export function count(value) {
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
}
