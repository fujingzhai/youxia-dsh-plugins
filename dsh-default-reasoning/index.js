import z from '@deepseek-ai/schemastery';
import { installDefaultPolicy, LEVELS } from './policy.js';

export const inject = ['llm'];
export const Config = z.object({ level: z.union([...LEVELS]).default(0).volatile() });
const namespace = 'default-reasoning';
const unavailable = 'The reasoning default is unavailable on this host.';

export function apply(ctx, config) {
  let active = false;
  const readLevel = () => config.level.get();
  ctx.effect(() => {
    let dispose;
    try {
      dispose = installDefaultPolicy(ctx.llm[Symbol.for('cordis.original')] ?? ctx.llm, readLevel);
    } catch (error) {
      ctx.logger.warn(`default-reasoning: ${error.message}`);
      return;
    }
    active = true;
    return () => { active = false; dispose(); };
  }, 'default-reasoning: effective model default');

  // Standard Settings is the UI-facing Host entry point; the Agent tool
  // uses the very same revision-fenced settings service to save this field.
  ctx.inject(['settings'], (scope) => {
    scope.effect(() => scope.settings.configure({ auto: false }, ctx.fiber));
    scope.inject(['tools'], (toolsCtx) => {
      toolsCtx.effect(() => toolsCtx.tools.register({
        name: 'default_reasoning_level',
        description: 'Read or set the global default reasoning level for models. Only change it when the user asks.',
        parameters: {
          level: { type: 'integer', enum: [...LEVELS], description: 'Omit to read. 0 follows the model; 1–5 select a global default.' },
        },
        output: {
          schema: {
            type: 'object', additionalProperties: false,
            properties: {
              ok: { type: 'boolean', required: true },
              level: { type: 'integer', enum: [...LEVELS] },
              reason: { type: 'string' },
            },
          },
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
        },
        async execute(args, exec) {
          exec.signal.throwIfAborted();
          try {
            if (!active) return { ok: false, reason: unavailable };
            const level = args?.level;
            if (level !== undefined) {
              if (!LEVELS.includes(level)) return { ok: false, reason: 'Level must be an integer from 0 through 5.' };
              const descriptor = scope.settings.describe().find(({ ns }) => ns === namespace);
              if (descriptor === undefined || !scope.settings.writable) return { ok: false, reason: unavailable };
              await scope.settings.mutate(namespace, [{ op: 'set', path: ['level'], value: level }], descriptor.revision);
            }
            return { ok: true, level: readLevel() };
          } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
          }
        },
      }));
    });
  });
}
