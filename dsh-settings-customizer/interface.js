import z from '@deepseek-ai/schemastery';
import { iconSpec } from './index.js';

export const name = 'interface-customizer';
const order = z.number().min(-1000000).max(1000000);
export const Config = z.object({
  sidebar: z.dict(z.object({ order, icon: iconSpec, pinned: z.boolean(), enabled: z.boolean() })).default({}).volatile(),
  views: z.dict(z.object({ order, label: z.string().min(1).max(120), pinned: z.boolean(), enabled: z.boolean() })).default({}).volatile(),
});
export function apply() {}
