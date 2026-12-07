import { describe, expect, it } from 'vitest';
import { formatCop } from './format-cop';

describe('formatCop', () => {
  it('formats integer Colombian pesos with currency symbol and thousand separators', () => {
    expect(formatCop(0)).toBe('$ 0');
    expect(formatCop(25000)).toBe('$ 25.000');
    expect(formatCop(135000)).toBe('$ 135.000');
  });
});
