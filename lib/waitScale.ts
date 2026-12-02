// Scale for the waiting-time chart: a round top value for the axis and compact
// labels for it ("45m", "3h", "2d")

const STEPS = [
  60, 120, 300, 600, 900, 1800, // up to half an hour
  3600, 2 * 3600, 3 * 3600, 6 * 3600, 12 * 3600, // hours
  86400, 2 * 86400, 3 * 86400, 7 * 86400, // days
]

// The smallest round value that is at least `seconds`
export function niceTimeMax(seconds: number): number {
  const step = STEPS.find(s => s >= seconds)
  return step ?? Math.ceil(seconds / (7 * 86400)) * 7 * 86400
}

export function formatDurationShort(seconds: number): string {
  if (seconds <= 0) return '0'
  if (seconds >= 86400) return `${Math.round((seconds / 86400) * 10) / 10}d`.replace('.0d', 'd')
  if (seconds >= 3600) return `${Math.round((seconds / 3600) * 10) / 10}h`.replace('.0h', 'h')
  return `${Math.max(1, Math.round(seconds / 60))}m`
}
