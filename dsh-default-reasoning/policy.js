/** Level 0 leaves model defaults alone. Levels 1–5 span the adapter's ordered choices. */
export const LEVELS = Object.freeze([0, 1, 2, 3, 4, 5]);

export function effortForLevel(level, efforts) {
  if (!Number.isInteger(level) || level < 1 || level > 5 || !efforts?.length) return undefined;
  // Nearest available rank, with ties toward the lower effort. In particular,
  // five levels map to the three ranks as 1, 1, 2, 2, 3.
  const index = Math.floor(((level - 1) * (efforts.length - 1) + 1) / 4);
  return efforts[index]?.id;
}

export function withGlobalDefault(info, level) {
  const effort = effortForLevel(level, info.reasoning?.efforts);
  if (effort === undefined || effort === info.reasoning.defaultEffort) return info;
  return { ...info, reasoning: { ...info.reasoning, defaultEffort: effort } };
}

/**
 * DSH 0.2.3's shared metadata boundary. Both the model catalog and request
 * preparation run the same normalizer, including when an adapter binds its
 * own call. Change only the detached default, before native validation and
 * durable request recording. Calls with a concrete effort still win.
 * There is no public cross-adapter metadata policy hook in this version.
 */
export function installDefaultPolicy(llm, readLevel) {
  const key = 'normalizeModelInfo';
  const own = Object.getOwnPropertyDescriptor(llm, key);
  const original = llm[key];
  if (typeof original !== 'function' || typeof llm.prepareCall !== 'function'
    || typeof llm.resolveModelInfo !== 'function') {
    throw new Error('The DSH model-default extension point is unavailable on this version.');
  }

  let active = true;
  function normalizedWithDefault(...args) {
    const info = Reflect.apply(original, this, args);
    return active ? withGlobalDefault(info, readLevel()) : info;
  }

  if (!Reflect.set(llm, key, normalizedWithDefault)) {
    throw new Error('The DSH model-default extension point is read-only.');
  }
  return () => {
    // If another plugin has wrapped us, leave its wrapper in place. Our
    // retained wrapper then forwards without applying this policy.
    active = false;
    if (llm[key] !== normalizedWithDefault) return;
    if (own === undefined) Reflect.deleteProperty(llm, key);
    else Object.defineProperty(llm, key, own);
  };
}
