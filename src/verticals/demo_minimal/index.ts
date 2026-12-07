import type { VerticalDefinition } from '../types';
import { copy } from './copy';
import { manifest } from './manifest';
import { theme } from './theme';

export const demoMinimalVertical: VerticalDefinition = {
  manifest,
  copy,
  theme,
};
