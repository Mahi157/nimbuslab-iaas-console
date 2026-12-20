/** Small display helpers shared by the console panels. */

export function money(value, digits = 4) {
  const number = Number(value);
  if (!Number.isFinite(number)) return (0).toFixed(digits);
  return number.toFixed(digits);
}

/**
 * Server bill plus the open Running interval since the snapshot was taken,
 * so the rupee figure ticks every second between polls.
 */
export function liveCost(line, state, generatedAt, nowMs) {
  if (!line) return "0.0000";
  const base = Number(line.totalCost) || 0;
  if (state !== "Running" || !generatedAt) return base.toFixed(4);
  const hourly = Number(line.hourlyRate) || 0;
  const extraHours = Math.max(0, nowMs - new Date(generatedAt).getTime()) / 3_600_000;
  return (base + extraHours * hourly).toFixed(4);
}

export function formatWhen(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function clampPercent(value) {
  const number = Number(value) || 0;
  return Math.max(0, Math.min(100, number));
}
