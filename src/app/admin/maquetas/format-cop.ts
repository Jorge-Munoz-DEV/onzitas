export function formatCop(amountCop: number): string {
  const rounded = Math.round(amountCop);
  const formattedDigits = new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 0,
  }).format(rounded);
  return `$ ${formattedDigits}`;
}
