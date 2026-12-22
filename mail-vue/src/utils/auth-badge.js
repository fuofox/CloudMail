// fork 新增（第三批）：安全评估前端展示辅助。
// riskScore 为 null/undefined 表示未评估（旧邮件或无 Authentication-Results）。
export function authPassCount(email) {
  if (!email) return 0
  return [email.authSpf, email.authDkim, email.authDmarc].filter(v => v === 'pass').length
}

export function authAssessed(email) {
  return email && email.riskScore !== null && email.riskScore !== undefined
}

export function riskLevel(email) {
  if (!authAssessed(email)) return 'unknown'
  if (email.riskScore >= 60) return 'high'
  if (email.riskScore >= 25) return 'medium'
  return 'low'
}

export function authResultKey(value) {
  if (value === 'pass') return 'authPass'
  if (value === 'fail') return 'authFail'
  if (value === 'none') return 'authNone'
  if (!value || value === 'unknown') return 'authUnknown'
  return 'authNone'
}
