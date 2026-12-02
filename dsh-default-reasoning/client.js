window.__ModuleLoader__.load({
  id: 'dsh-default-reasoning',
  factory(require) {
    const { createElement: h, useId, useRef, useState, useSyncExternalStore } = require('react');
    const ns = 'default-reasoning';
    const tiers = [1, 2, 3, 4, 5];
    const copy = {
      zh: {
        title: '全局默认推理档位',
        description: '切换模型时生效，不覆盖会话已选档位。',
        follow: '跟随模型', tier: '第 {level} 档',
        mapping: '三档模型：1–2 低档，3–4 中档，5 高档。',
        saving: '正在保存…', saved: '已保存', loading: '正在读取设置…',
        failed: '未能保存，请重试。', unavailable: '当前无法编辑此设置。',
        readFailed: '无法读取设置，请刷新后重试。',
      },
      en: {
        title: 'Global default reasoning',
        description: 'Applies when switching models without overriding session choices.',
        follow: 'Follow model', tier: 'Level {level}',
        mapping: 'Three-tier models: 1–2 low, 3–4 medium, 5 high.',
        saving: 'Saving…', saved: 'Saved', loading: 'Loading preference…',
        failed: 'Could not save. Try again.', unavailable: 'This preference is not currently editable.',
        readFailed: 'Could not load the preference. Refresh to try again.',
      },
    };

    // Use the host's settings-card and segmented-control materials. Native
    // radios provide one tab stop, arrow keys and announced selection state.
    const css = `
      .dsh-global-reasoning{box-sizing:border-box;display:grid;gap:8px;max-width:720px;padding:12px 14px;border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);color:var(--dsw-alias-label-primary)}
      .dsh-global-reasoning__row,.dsh-global-reasoning__footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 16px}
      .dsh-global-reasoning__row{row-gap:10px}
      .dsh-global-reasoning__copy{flex:1 1 240px;min-width:0}
      .dsh-global-reasoning__title{margin:0;font-size:14px;font-weight:500;line-height:22px}
      .dsh-global-reasoning__hint,.dsh-global-reasoning__status{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
      .dsh-global-reasoning__copy>.dsh-global-reasoning__hint{margin-top:2px}
      .dsh-global-reasoning__controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;max-width:100%;min-width:0}
      .dsh-global-reasoning__scale{box-sizing:border-box;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px;padding:3px;inline-size:196px;max-inline-size:100%;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}
      .dsh-global-reasoning__choice{position:relative;display:block;min-width:0}
      .dsh-global-reasoning__choice>input{position:absolute;inset:0;inline-size:100%;block-size:100%;margin:0;opacity:0;cursor:pointer}
      .dsh-global-reasoning__pill{box-sizing:border-box;display:grid;place-items:center;min-height:32px;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-secondary);font-size:13px;font-weight:500;line-height:20px;font-variant-numeric:tabular-nums;white-space:nowrap}
      .dsh-global-reasoning__follow .dsh-global-reasoning__pill{min-height:38px;padding-inline:10px;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md)}
      .dsh-global-reasoning__choice>input:checked+.dsh-global-reasoning__pill{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-state-business-primary)}
      .dsh-global-reasoning__choice>input:focus-visible+.dsh-global-reasoning__pill{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
      .dsh-global-reasoning__choice>input:disabled{cursor:default}
      .dsh-global-reasoning__choice>input:disabled+.dsh-global-reasoning__pill{opacity:.55}
      .dsh-global-reasoning__status[data-state='saved']{color:var(--dsw-alias-state-success-primary)}
      .dsh-global-reasoning__status:is([data-state='failed'],[data-state='readFailed']){color:var(--dsw-alias-state-warn-label)}
      @media (hover:hover){.dsh-global-reasoning__choice:hover>input:not(:checked,:disabled)+.dsh-global-reasoning__pill{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}}
    `;

    function SettingsCard({ form, settings, t }) {
      const id = useId();
      const pref = useSyncExternalStore(listener => form.subscribe(listener), () => form.getSnapshot());
      const failedToLoad = useSyncExternalStore(listener => settings.subscribe(listener), () => {
        const snapshot = settings.getSnapshot();
        return snapshot.status === 'idle' && snapshot.error !== null;
      });
      const [pending, setPending] = useState(null);
      const [feedback, setFeedback] = useState('');
      const latestWrite = useRef(0);
      const ready = pref.status === 'ready';
      const editable = ready && pref.writable;
      const value = pending ?? (ready ? pref.value?.level ?? 0 : null);
      const status = pending !== null ? 'saving' : pref.status === 'loading' ? (failedToLoad ? 'readFailed' : 'loading')
        : !ready || !pref.writable ? 'unavailable' : feedback;

      async function choose(level) {
        if (!editable || value === level) return;
        const write = ++latestWrite.current;
        setPending(level);
        setFeedback('');
        let saved = false;
        try { saved = await form.set('level', level); }
        catch { /* Report the same failure whether a save was refused or disconnected. */ }
        if (write !== latestWrite.current) return;
        setPending(null);
        setFeedback(saved ? 'saved' : 'failed');
      }

      const choice = (level) => h('label', {
        key: level,
        className: `dsh-global-reasoning__choice${level === 0 ? ' dsh-global-reasoning__follow' : ''}`,
      }, h('input', {
        type: 'radio', name: `${id}-level`, value: level, checked: value === level,
        disabled: !editable, onChange: () => { void choose(level); },
        'aria-label': level === 0 ? t('follow') : t('tier', { level }),
      }), h('span', { className: 'dsh-global-reasoning__pill', 'aria-hidden': true }, level === 0 ? t('follow') : level));

      return h('section', { className: 'dsh-global-reasoning', 'aria-labelledby': `${id}-label` },
        h('style', null, css),
        h('div', { className: 'dsh-global-reasoning__row' },
          h('div', { className: 'dsh-global-reasoning__copy' },
            h('h3', { id: `${id}-label`, className: 'dsh-global-reasoning__title' }, t('title')),
            h('p', { id: `${id}-help`, className: 'dsh-global-reasoning__hint' }, t('description'))),
          h('div', {
            role: 'radiogroup', className: 'dsh-global-reasoning__controls', 'aria-labelledby': `${id}-label`,
            'aria-describedby': `${id}-help ${id}-mapping`,
          }, choice(0), h('div', { className: 'dsh-global-reasoning__scale' }, tiers.map(choice)))),
        h('div', { className: 'dsh-global-reasoning__footer' },
          h('p', { id: `${id}-mapping`, className: 'dsh-global-reasoning__hint' }, t('mapping')),
          h('div', { role: 'status', className: 'dsh-global-reasoning__status', 'data-state': status }, status ? t(status) : null)));
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, copy), 'default-reasoning: UI locale');
        const form = ctx.configForms.get(ns);
        const settings = ctx.configForms.describe();
        ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
          name: 'settings.models.footer', id: ns, order: 5, locale: ns, inject: () => ({ form, settings }),
        }, SettingsCard));
      },
    };
  },
});
