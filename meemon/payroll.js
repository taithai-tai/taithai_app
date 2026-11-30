export const targetMinutes = 30 * 60;

const componentNames = ['เงินที่ได้แน่นอน', 'ค่าไลฟ์', 'โบนัสผลงาน', 'โบนัสจิตพิสัย'];
const componentColors = ['gold', 'mint', 'lavender', 'peach'];

export function calculatePayroll(record) {
  const rates = [
    5,
    65 * Math.min((record.minutes ?? 0) / targetMinutes, 1),
    record.work,
    record.spirit,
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
    components: rates.map((rate, index) => ({
      name: componentNames[index],
      color: componentColors[index],
      rate,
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
