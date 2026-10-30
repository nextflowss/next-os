export function formatCompactCredits(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return "—";

  const compact = (number) => {
    const rounded = Math.round(number * 10) / 10;
    return Number.isInteger(rounded)
      ? String(rounded)
      : String(rounded).replace(".", ",");
  };

  if (amount >= 1_000_000) return `${compact(amount / 1_000_000)}mi`;
  if (amount >= 1_000) return `${compact(amount / 1_000)}mil`;
  return String(Math.round(amount));
}

export function creditProgressTone(percent) {
  const value = Number(percent || 0);
  if (value >= 100) return "danger";
  if (value >= 80) return "warning";
  return "normal";
}
