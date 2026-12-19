// Pure helpers for the served model name returned by the AI map reader.
// Nexus Auto picks a model per request; the response's `model` field names it.
// We accept only a safe short token and show only the part after the last "/".

const SERVED_MODEL_RE = /^[A-Za-z0-9._/-]{1,80}$/

/** Returns the sanitised served-model id, or '' when missing / unsafe. */
export function sanitizeServedModel(raw) {
  if (typeof raw !== 'string') return ''
  const s = raw.trim()
  if (!s || s.length > 80 || !SERVED_MODEL_RE.test(s)) return ''
  return s
}

/** The display name: the part after the last "/" (or '' when there is none). */
export function servedModelLabel(raw) {
  const s = sanitizeServedModel(raw)
  if (!s) return ''
  const cut = s.lastIndexOf('/')
  const name = cut >= 0 ? s.slice(cut + 1) : s
  return name || ''
}
