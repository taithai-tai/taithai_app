export const targetMinutes = 30 * 60;

export const payrollAllocations = Object.freeze([
  { key: 'guaranteed', name: 'เงินที่ได้แน่นอน', color: 'gold', weight: 5 },
  { key: 'live', name: 'ค่าไลฟ์', color: 'mint', weight: 65 },
  { key: 'work', name: 'โบนัสผลงาน', color: 'lavender', weight: 15 },
  { key: 'spirit', name: 'โบนัสจิตพิสัย', color: 'peach', weight: 15 },
].map((allocation) => Object.freeze(allocation)));

function boundedValue(value, maximum) {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), maximum) : 0;
}

export function calculatePayroll(record) {
  const [guaranteed, live, work, spirit] = payrollAllocations;
  const rates = [
    guaranteed.weight,
    live.weight * (boundedValue(record.minutes, targetMinutes) / targetMinutes),
    boundedValue(record.work, work.weight),
    boundedValue(record.spirit, spirit.weight),
  ];

  // Allocate the remaining satang to the largest fractional components.
  // This keeps the displayed components equal to the rounded total.
  const baseSatang = Math.round(record.base * 100);
  const exactAmounts = rates.map((rate) => (baseSatang * rate) / 100);
  const totalSatang = Math.round(exactAmounts.reduce((sum, amount) => sum + amount, 0));
  const amounts = exactAmounts.map((amount) => Math.floor(amount));
  const order = exactAmounts
    .map((amount, index) => ({ index, remainder: amount - amounts[index] }))
    .sort((a, b) => b.remainder - a.remainder);
  const remaining = totalSatang - amounts.reduce((sum, amount) => sum + amount, 0);

  for (const { index } of order.slice(0, remaining)) amounts[index] += 1;

  return {
    total: totalSatang / 100,
    components: payrollAllocations.map(({ name, color }, index) => ({
      name,
      color,
      rate: rates[index],
      amount: amounts[index] / 100,
    })),
  };
}

export function characterState(minutes) {
  if (minutes === null) return 'waiting';
  if (minutes === 0) return 'gaming';
  if (minutes < targetMinutes) return 'live';
  if (minutes === targetMinutes) return 'goal';
  return 'tired';
}
