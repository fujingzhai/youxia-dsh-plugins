window.__ModuleLoader__.load({
  id: "dsh-settings-customizer",
  factory(require) {
    const SECTION = "settings.section";
    const ICON = "settings.section.icon";
    const CONFIG_SLOT = "plugins.bundle.config";
    const ACTION_SLOT = "plugins.detail.actions";
    const PACKAGE = "dsh-settings-customizer";
    const BUMP = "dsh-settings-customizer-bump";
    const ORDER_LIMIT = 1000000;
    const OFFICIAL = new Set([
      "account", "general", "models", "plugins", "agent-presets", "archived-sessions"
    ]);

    // 公共默认没有个人规则；实际配置来自 DSH profile。
    const RULES = {};

    // 内置描边图标；也可以在规则里用 { paths: ["SVG path"], viewBox: "0 0 24 24" }。
    const ICONS = {
      "credit-card": ["M3 5h18v14H3z", "M3 10h18", "M7 15h4"],
      code: ["m8 6-6 6 6 6", "m16 6 6 6-6 6", "m14 3-4 18"],
      bot: ["M5 7h14v13H5z", "M12 3v4", "M9 12h.01M15 12h.01", "M9 16h6", "M2 11v5M22 11v5"],
      globe: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0", "M3 12h18", "M12 3c5 5 5 13 0 18-5-5-5-13 0-18"],
      star: ["m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"]
    };
    const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
    const originalFields = new WeakMap();
    const ownerIcons = new WeakSet();
    const nativeIconNames = new Map([
      ["account", "user"], ["models", "data"], ["plugins", "personalization"],
      ["agent-presets", "agent-preset"], ["archived-sessions", "archive"], ["remote-connection", "remote-connection"]
    ]);
    const palette = [
      ["settings", "通用", "Settings"], ["user", "账户", "Account"], ["data", "模型", "Models"],
      ["personalization", "滑块", "Sliders"], ["agent-preset", "智能体", "Agent"], ["archive", "归档", "Archive"],
      ["remote-connection", "设备", "Device"], ["cordis-plugin", "插件", "Plugin"], ["layers", "图层", "Layers"],
      ["globe", "网络", "Globe"], ["code", "代码", "Code"], ["api", "接口", "API"],
      ["folder-open", "文件夹", "Folder"], ["database", "数据库", "Database"], ["clock", "时钟", "Clock"],
      ["gauge", "仪表", "Gauge"], ["shield", "盾牌", "Shield"], ["list-pen", "清单", "List"],
      ["hub", "连接", "Connections"], ["enhance", "星芒", "Sparkles"], ["credit-card", "卡片", "Card"],
      ["bot", "机器人", "Robot"], ["star", "星形", "Star"], ["users", "成员", "Members"],
      ["wifi", "无线网络", "Wi-Fi"], ["browse", "浏览", "Browse"], ["link", "链接", "Link"],
      ["mail-unread", "邮件", "Mail"], ["paper-plane", "发送", "Send"], ["share", "分享", "Share"],
      ["download", "下载", "Download"], ["upload", "上传", "Upload"], ["save", "保存文件", "Save file"],
      ["workspace-tree", "目录树", "Workspace tree"], ["project-add", "项目", "Project"], ["paperclip", "附件", "Attachment"],
      ["branch", "分支", "Branch"], ["queue", "队列", "Queue"], ["checklist", "待办", "Checklist"],
      ["flat-list", "列表", "List view"], ["alarm-clock", "定时", "Schedule"], ["goal", "目标", "Goal"],
      ["think", "思考", "Reasoning"], ["skill", "技能", "Skill"], ["context-injection", "上下文", "Context"],
      ["inspect", "检查", "Inspect"], ["search", "搜索", "Search"], ["eye", "查看", "View"],
      ["light", "日间", "Light"], ["dark", "夜间", "Dark"], ["pin", "固定", "Pin"],
      ["microphone", "麦克风", "Microphone"], ["speaker", "扬声器", "Speaker"], ["info", "信息", "Info"]
    ];
    const spriteId = glyph => `dsw-icon-${glyph}-outline-medium`;

    function sprite(glyph, size = 16) {
      const h = require("react").createElement;
      return h("svg", { width: size, height: size, "aria-hidden": true, focusable: false },
        h("use", { href: `#${spriteId(glyph)}` }));
    }

    function createPolicy(rules, { autoOrder = false, extraStart = 40 } = {}) {
      const assigned = new Map();
      let extra = extraStart;
      return {
        desired(id) {
          if (typeof id !== "string" || id === BUMP) return undefined;
          const rule = has(rules, id) ? rules[id] : undefined;
          if (Number.isFinite(rule?.order)) return rule.order;
          if (!autoOrder || OFFICIAL.has(id)) return undefined;
          if (!assigned.has(id)) assigned.set(id, extra++);
          return assigned.get(id);
        }
      };
    }

    function makeIcon(spec) {
      if (typeof spec === "function") return props => spec(props);
      if (typeof spec === "string" && /^dsh:[a-z][a-z0-9-]{0,63}$/.test(spec)) {
        const glyph = spec.slice(4);
        return ({ size }) => sprite(glyph, size);
      }
      const paths = typeof spec === "string" && has(ICONS, spec) ? ICONS[spec] : spec?.paths;
      if (!Array.isArray(paths) || paths.length === 0 || paths.some(path => typeof path !== "string")) {
        throw new Error(`dsh-settings-customizer: 无效图标 ${String(spec)}`);
      }
      const viewBox = typeof spec === "object" ? spec.viewBox ?? "0 0 24 24" : "0 0 24 24";
      const height = Number(String(viewBox).trim().split(/[\s,]+/)[3]);
      // 16 格对齐 DSH 设置导航 medium 图标（线宽 1.3）；24 格内置图标保持 1.7。
      const strokeWidth = height === 16 ? 1.3 : 1.7;
      return function SettingsNavIcon({ size = 16 }) {
        const h = require("react").createElement;
        return h("svg", {
          width: size, height: size, viewBox, fill: "none", stroke: "currentColor",
          strokeWidth, strokeLinecap: "round", strokeLinejoin: "round",
          "aria-hidden": true, focusable: false
        }, ...paths.map((d, key) => h("path", { d, key })));
      };
    }

    function project(entries) {
      return entries
        .map(entry => ({ id: entry.options?.id ?? "", order: entry.options?.order ?? 0 }))
        .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
    }

    function install(slots, rules = RULES, options = {}) {
      if (typeof slots?.register !== "function" || slots.register.dshSettingsCustomizer) return () => {};
      const token = {};
      const icons = new Map(Object.entries(rules)
        .filter(([, rule]) => rule?.icon !== undefined)
        .map(([id, rule]) => [id, { component: makeIcon(rule.icon), dispose: undefined, priority: undefined }]));
      for (const icon of icons.values()) ownerIcons.add(icon.component);
      const policy = createPolicy(rules, options);
      const original = slots.register;
      const rawRegister = (options, component) => original.call(slots, options, component);
      const saved = new Map();
      const ready = new Set();
      const stops = [];
      let busy = false;
      let stopped = false;

      // 保存原始字段，卸载时只还原仍由本插件控制的值。
      function setField(entry, key, value) {
        if (entry.options[key] === value) return false;
        let fields = saved.get(entry);
        if (!fields) saved.set(entry, fields = new Map());
        const previous = fields.get(key);
        if (!previous || entry.options[key] !== previous.applied) {
          fields.set(key, { had: has(entry.options, key), value: entry.options[key], applied: value });
        } else {
          previous.applied = value;
        }
        originalFields.set(entry, fields);
        entry.options[key] = value;
        return true;
      }

      // 台账没有公开的字段更新接口：用瞬时空项触发版本更新，不留导航项。
      function bump() {
        const dispose = rawRegister({ name: SECTION, id: BUMP, order: 1e9, label: "" }, () => null);
        dispose();
      }

      function retune() {
        if (busy || stopped || typeof slots.entries !== "function") return;
        busy = true;
        try {
          if (ready.has(SECTION)) {
            let changed = false;
            const entries = slots.entries(SECTION) ?? [];
            const live = new Set(entries);
            for (const entry of saved.keys()) if (!live.has(entry)) saved.delete(entry);
            for (const entry of entries) {
              const id = entry.options?.id;
              if (id === BUMP || !entry.options) continue;
              const order = policy.desired(id);
              if (order !== undefined) changed = setField(entry, "order", order) || changed;
              const rule = has(rules, id) ? rules[id] : undefined;
              if (rule?.label !== undefined) changed = setField(entry, "label", rule.label) || changed;
            }
            if (changed) bump();
          }
          if (ready.has(ICON)) {
            for (const [id, icon] of icons) {
              const entries = (slots.entries(ICON) ?? []).filter(entry => entry.options.id === id);
              const own = entries.find(entry => entry.component === icon.component);
              const others = entries.filter(entry => entry !== own);
              const minimum = Math.min(0, ...others.map(entry => entry.options.priority ?? 0));
              if (own && icon.priority < minimum) continue;
              if (icon.dispose) icon.dispose();
              icon.priority = minimum - 1;
              // 官方的优先级遮蔽机制：同 id、较低 priority 胜出；不改动原图标。
              icon.dispose = rawRegister({ name: ICON, id, priority: icon.priority }, icon.component);
            }
          }
        } finally {
          busy = false;
        }
      }

      function register(options, component) {
        const icon = options?.name === ICON ? icons.get(options.id) : undefined;
        // 后来的原图标若刚好使用覆盖项的 priority，先让位再以更低值重新覆盖。
        if (icon?.dispose && icon.priority === (options.priority ?? 0)) {
          const previousBusy = busy;
          busy = true;
          try {
            icon.dispose();
            icon.dispose = undefined;
            return rawRegister(options, component);
          } finally {
            busy = previousBusy;
            retune();
          }
        }
        const dispose = rawRegister(options, component);
        if (options?.name === SECTION || options?.name === ICON) retune();
        return dispose;
      }
      register.dshSettingsCustomizer = token;
      slots.register = register;

      function watch(name) {
        const start = () => {
          ready.add(name);
          // 先订阅，再修正；真实台账通知按微任务合并，测试也覆盖同步通知。
          const unsubscribe = typeof slots.subscribe === "function" ? slots.subscribe(name, retune) : undefined;
          retune();
          return () => {
            if (typeof unsubscribe === "function") unsubscribe();
            ready.delete(name);
            if (name === ICON) {
              for (const icon of icons.values()) {
                if (icon.dispose) icon.dispose();
                icon.dispose = undefined;
              }
            }
          };
        };
        if (typeof slots.inject === "function") stops.push(slots.inject(name, start));
        else stops.push(start());
      }

      function stop() {
        if (stopped) return;
        stopped = true;
        const sectionReady = ready.has(SECTION);
        for (const dispose of stops.reverse()) if (typeof dispose === "function") dispose();
        // Cordis Service Proxy 可能每次返回新的 bound function，不能比较函数引用。
        if (slots.register.dshSettingsCustomizer === token) slots.register = original;
        const live = new Set(slots.entries?.(SECTION) ?? []);
        let changed = false;
        for (const [entry, fields] of saved) {
          originalFields.delete(entry);
          if (!live.has(entry)) continue;
          for (const [key, previous] of fields) {
            if (entry.options[key] !== previous.applied) continue;
            if (previous.had) entry.options[key] = previous.value;
            else delete entry.options[key];
            changed = true;
          }
        }
        saved.clear();
        if (changed && sectionReady) bump();
      }

      try {
        watch(SECTION);
        if (icons.size) watch(ICON);
      } catch (error) {
        stop();
        throw error;
      }
      return stop;
    }

    // Host settings 表单是唯一配置来源；不从仓库文件、localStorage 或公开资源取个人规则。
    function bindConfig(slots, form) {
      let stop;
      let fingerprint;
      function refresh() {
        const snapshot = form.getSnapshot();
        if (snapshot.status === "unavailable") {
          if (stop) stop();
          stop = undefined;
          fingerprint = undefined;
          return;
        }
        if (snapshot.status !== "ready" || !snapshot.value) return;
        const { rules = {}, autoOrder = false, extraStart = 40 } = snapshot.value;
        const next = JSON.stringify([rules, autoOrder, extraStart]);
        if (next === fingerprint) return;
        // 先检查图标，错误值不会拆掉当前已接受的配置。
        for (const rule of Object.values(rules)) if (rule.icon !== undefined) makeIcon(rule.icon);
        if (stop) stop();
        stop = install(slots, rules, { autoOrder, extraStart });
        fingerprint = next;
      }
      const unsubscribe = form.subscribe(refresh);
      refresh();
      return () => {
        unsubscribe();
        if (stop) stop();
      };
    }

    function resolveLabel(label, id) {
      return (typeof label === "function" ? label() : label) || id;
    }

    function originalField(entry, key) {
      const field = originalFields.get(entry)?.get(key);
      return field && entry.options[key] === field.applied ? field.value : entry.options[key];
    }

    function menuRows(sections, icons, snapshot, { edits = new Map(), resetAuto = false } = {}) {
      const originalIcons = new Map();
      for (const entry of icons) {
        if (ownerIcons.has(entry.component)) continue;
        const id = entry.options.id;
        const previous = originalIcons.get(id);
        if (!previous || (entry.options.priority ?? 0) < (previous.options.priority ?? 0)) originalIcons.set(id, entry);
      }
      const rows = new Map();
      for (const entry of sections) {
        const { id, label } = entry.options;
        if (!id || id === BUMP || rows.has(id)) continue;
        const rule = fieldAt(snapshot.value, ["rules", id]);
        const inherited = fieldAt(snapshot.base, ["rules", id]);
        const originalLabel = resolveLabel(originalField(entry, "label"), id);
        const liveLabel = resolveLabel(label, id);
        const edit = edits.get(id);
        rows.set(id, {
          id, liveLabel, originalLabel,
          label: has(edit ?? {}, "label") ? (edit.label ?? inherited?.label ?? originalLabel) || id : liveLabel,
          order: (has(edit ?? {}, "order") ? edit.order ?? inherited?.order ?? originalField(entry, "order")
            : resetAuto && rule?.order === undefined ? originalField(entry, "order") : entry.options.order) ?? 0,
          canRestoreLabel: has(edit ?? {}, "label") ? edit.label !== null : hasOverride(snapshot, ["rules", id, "label"]),
          icon: has(edit ?? {}, "icon") ? edit.icon ?? inherited?.icon : rule?.icon,
          originalIcon: originalIcons.get(id)
        });
      }
      return [...rows.values()].sort((a, b) => a.order - b.order);
    }

    // Only give the moved item a new order when there is room. For a tied
    // position, spread the affected neighbours within the closest open gap.
    function moveOrders(rows, from, to) {
      if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return [];
      const next = [...rows];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      let start = to;
      let end = to;
      while (start > 0 || end < next.length - 1) {
        const left = next[start - 1]?.order ?? -ORDER_LIMIT;
        const right = next[end + 1]?.order ?? ORDER_LIMIT;
        if (right - left > (end - start + 2) * 1e-7) break;
        start = Math.max(0, start - 1);
        end = Math.min(next.length - 1, end + 1);
      }
      const count = end - start + 1;
      const left = next[start - 1]?.order;
      const right = next[end + 1]?.order;
      const low = left ?? Math.max(-ORDER_LIMIT, (right ?? 0) - count - 1);
      const high = right ?? Math.min(ORDER_LIMIT, (left ?? 0) + count + 1);
      const step = (high - low) / (count + 1);
      return next.slice(start, end + 1).map(({ id }, i) => [id, low + step * (i + 1)]);
    }

    function fieldAt(value, path) {
      return path.reduce((node, key) => node != null && has(node, key) ? node[key] : undefined, value);
    }

    function sameField(a, b) {
      if (a === b) return true;
      if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
      const keys = Object.keys(a);
      return keys.length === Object.keys(b).length && keys.every(key => has(b, key) && sameField(a[key], b[key]));
    }

    function hasOverride(snapshot, path) {
      return snapshot.user !== undefined ? fieldAt(snapshot.user, path) !== undefined
        : !sameField(fieldAt(snapshot.value, path), fieldAt(snapshot.base, path));
    }

    function fieldState(snapshot, path) {
      return { value: fieldAt(snapshot.value, path), inherited: fieldAt(snapshot.base, path), overridden: hasOverride(snapshot, path) };
    }

    const opKey = path => JSON.stringify(path);
    const needsWrite = (field, op) => op.op === "unset" ? field.overridden : !sameField(field.value, op.value);
    const ruleOp = (id, key, value) => value == null ? { op: "unset", path: ["rules", id, key] }
      : { op: "set", path: ["rules", id, key], value: key === "label" ? value.trim() : value };
    const invalidName = op => op.path[2] === "label" && op.op === "set" && !op.value;

    function stageOps(draft, snapshot, ops) {
      const next = new Map(draft);
      for (const op of ops) {
        const key = opKey(op.path);
        const before = next.get(key)?.before ?? fieldState(snapshot, op.path);
        if (invalidName(op) || needsWrite(before, op)) next.set(key, { op, before });
        else next.delete(key);
      }
      return next;
    }

    // Expand a reset when the user clicks, not at save time or during retries.
    function resetOrders(draft, snapshot) {
      const ids = new Set(Object.keys(snapshot.value?.rules ?? {}));
      for (const { op } of draft.values()) if (op.path[2] === "order") ids.add(op.path[1]);
      return stageOps(draft, snapshot, [
        { op: "set", path: ["autoOrder"], value: false },
        ...[...ids].map(id => ruleOp(id, "order", null))
      ]);
    }

    function planOps(draft, snapshot) {
      const safe = [], conflicts = [];
      for (const { op, before } of draft.values()) {
        if (invalidName(op)) continue;
        const latest = fieldState(snapshot, op.path);
        if (!needsWrite(latest, op)) continue;
        if (!sameField(before.value, latest.value) || before.overridden !== latest.overridden
          || (op.op === "unset" && !sameField(before.inherited, latest.inherited))) {
          conflicts.push({ op, latest, desired: op.op === "set" ? op.value : latest.inherited });
        } else {
          safe.push(op);
        }
      }
      return { safe, conflicts };
    }

    function previewOps(ops) {
      const edits = new Map();
      let resetAuto = false;
      for (const op of ops) {
        if (op.path[0] === "autoOrder") resetAuto = true;
        else {
          const [, id, key] = op.path;
          edits.set(id, { ...edits.get(id), [key]: op.op === "set" ? op.value : null });
        }
      }
      return { edits, resetAuto };
    }

    const writable = snapshot => snapshot.status === "ready" && snapshot.writable && snapshot.revision !== undefined;
    const invalidLabel = draft => [...draft.values()].some(({ op }) => invalidName(op));

    async function commitDraft(form, draft, review) {
      if (invalidLabel(draft)) return "refused";
      let snapshot = form.getSnapshot();
      // An explicit conflict decision belongs to the exact view the user saw.
      if (review && snapshot !== review.snapshot) return "reviewAgain";
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!writable(snapshot)) return "refused";
        const { safe, conflicts } = planOps(draft, snapshot);
        if (!review && conflicts.length) return "review";
        const ops = review?.overwrite ? [...safe, ...conflicts.map(item => item.op)] : safe;
        const kept = review && !review.overwrite;
        if (!ops.length) return kept ? "kept" : "upToDate";
        if (await form.mutate(ops, snapshot.revision)) return kept ? "kept" : "saved";
        const latest = form.getSnapshot();
        // A refusal is not necessarily a revision conflict. Never retry at the
        // same revision or carry an overwrite approval to a different revision.
        if (review) return latest.revision !== snapshot.revision ? "reviewAgain" : "refused";
        if (latest.revision === snapshot.revision) return "refused";
        snapshot = latest;
      }
      return writable(snapshot) && planOps(draft, snapshot).conflicts.length ? "review" : "refused";
    }

    function iconPrompt(row, zh) {
      const target = JSON.stringify({ id: row.id, label: row.label });
      const field = JSON.stringify(["rules", row.id, "icon"]);
      const example = '{"viewBox":"0 0 16 16","paths":["M3 4h10v8H3z"]}';
      return zh
        ? `请为 DSH 设置菜单里的栏目 ${target} 设计一个简洁、易辨认的单色描边图标。使用 16×16 网格，按 1.3 的线宽和圆角设计，给四周留出边距。图标格式示例为 ${example}，请从头设计有效的 SVG path d 数据。找到当前 DSH profile 的 cordis.patch.yml，在 id 为 settings-customizer、name 为 dsh-settings-customizer 的条目中，仅写入 config 下的字段路径 ${field}，保留其余配置。此条目缺失时，在用户配置中新增同 id 和 name 的覆盖条目。若无法确认当前 profile 或无法写入，给出设计结果供我应用。`
        : `Design a simple, recognizable outline icon for the DSH settings menu entry ${target}. Use a 16×16 grid, 1.3-unit round strokes, and some padding. Use valid SVG path d data in this format: ${example}. Find the active DSH profile's cordis.patch.yml. In the entry with id settings-customizer and name dsh-settings-customizer, update only the field path ${field} under config and preserve the other settings. If the entry is missing, add a user override with that id and name. If the active profile cannot be confirmed or the file cannot be written, show me the resulting icon data.`;
    }

    const panelCss = `
.yx-nav-editor{display:grid;gap:12px;min-width:0;font-size:13px;color:var(--dsw-alias-label-primary)}
.yx-nav-editor :where(h3,p,ol){margin:0}.yx-nav-editor h3{font-size:15px;font-weight:600;line-height:22px}
.yx-nav-editor .yx-nav-note{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.55}
.yx-nav-editor .yx-nav-list{padding:0;list-style:none;border:1px solid var(--dsw-alias-border-l2,#8883);border-radius:12px}
.yx-nav-editor .yx-nav-list>li{position:relative}.yx-nav-editor .yx-nav-list>li+li{border-top:1px solid var(--dsw-alias-border-l2,#8883)}
.yx-nav-editor .yx-nav-list>li[data-drop]::after{content:"";height:2px;background:var(--dsw-alias-interactive-bg-primary,#4d6bfe);position:absolute;inset-inline:6px;pointer-events:none;z-index:1}
.yx-nav-editor li[data-drop="before"]::after{top:-1px}.yx-nav-editor li[data-drop="after"]::after{bottom:-1px}
.yx-nav-editor .yx-nav-row{display:grid;grid-template-columns:20px 32px minmax(0,1fr) auto;align-items:center;gap:8px;padding:5px 10px;min-height:40px;box-sizing:border-box}
.yx-nav-editor .yx-nav-grip{color:var(--dsw-alias-label-tertiary);cursor:grab;display:grid;place-items:center;touch-action:none}.yx-nav-editor .yx-nav-grip:active{cursor:grabbing}
.yx-nav-editor .yx-nav-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.yx-nav-editor button{display:inline-flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;cursor:pointer;font:inherit;color:inherit;border:1px solid transparent;border-radius:7px;background:transparent;min-height:28px;padding:0 9px}
.yx-nav-editor button:focus-visible{outline:2px solid var(--dsw-alias-interactive-bg-primary,#4d6bfe);outline-offset:1px}
.yx-nav-editor button:disabled{opacity:.32;cursor:default}.yx-nav-editor button:hover:not(:disabled),.yx-nav-editor button[aria-expanded="true"],.yx-nav-editor button[aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-hover,#8882)}
.yx-nav-editor button.yx-nav-square{width:30px;padding:0}
.yx-nav-editor button.yx-nav-icon{border-color:var(--dsw-alias-border-l2,#8883)}
.yx-nav-editor button.yx-nav-primary{background:var(--dsw-alias-interactive-bg-primary,#4d6bfe);color:white}
.yx-nav-editor button.yx-nav-primary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-primary,#4d6bfe);filter:brightness(1.09)}
.yx-nav-editor .yx-nav-tools,.yx-nav-editor .yx-nav-actions{display:flex;gap:5px;align-items:center}.yx-nav-editor .yx-nav-actions{flex-wrap:wrap}
.yx-nav-editor .yx-nav-actions .yx-nav-note{flex:1 1 auto}
.yx-nav-editor button.yx-nav-name-button{min-width:0;justify-self:start;max-width:100%;justify-content:flex-start;padding-inline:5px}
.yx-nav-editor .yx-nav-name-button svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.yx-nav-editor .yx-nav-rename,.yx-nav-editor .yx-nav-review{display:grid;gap:8px;padding:10px 12px;background:var(--dsw-alias-bg-layer-2,transparent)}
.yx-nav-editor .yx-nav-rename{border-top:1px solid var(--dsw-alias-border-l2)}
.yx-nav-editor .yx-nav-rename label{display:grid;gap:4px;flex:1 1 170px;min-width:0}
.yx-nav-editor .yx-nav-rename input{box-sizing:border-box;width:100%;min-width:0;min-height:32px;padding-inline:8px;font:inherit;color:inherit;background:transparent;border:1px solid var(--dsw-alias-border-l2);border-radius:7px}
.yx-nav-editor .yx-nav-rename input:focus-visible{outline:2px solid var(--dsw-alias-interactive-bg-primary);outline-offset:1px}
.yx-nav-editor .yx-nav-rename .yx-nav-actions{align-items:end}
.yx-nav-editor .yx-nav-review{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;overflow-wrap:anywhere}
.yx-nav-editor .yx-nav-review h4,.yx-nav-editor .yx-nav-review :where(ul,dl,dd){margin:0}
.yx-nav-editor .yx-nav-review ul{padding:0;list-style:none;display:grid;gap:8px}
.yx-nav-editor .yx-nav-review li{border-top:1px solid var(--dsw-alias-border-l2);padding-top:7px}
.yx-nav-editor .yx-nav-review dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:6px;margin-top:3px}
.yx-nav-editor .yx-nav-review dd{display:flex;align-items:center;gap:5px;min-width:0}
.yx-nav-editor .yx-nav-picker{display:grid;gap:10px;padding:10px 12px 12px;border-top:1px solid var(--dsw-alias-border-l2,#8883);background:var(--dsw-alias-bg-layer-2,transparent)}
.yx-nav-editor .yx-nav-palette{display:grid;grid-template-columns:repeat(auto-fit,minmax(30px,1fr));gap:4px}
.yx-nav-editor .yx-nav-palette button{width:100%;min-height:32px}
.yx-nav-editor .yx-nav-error{color:var(--dsw-alias-label-error,#e44848)}
.yx-nav-editor h3:focus{outline:none}
.yx-nav-jump{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;cursor:pointer;color:inherit;font:inherit;font-size:12px;min-height:28px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2,#8883);border-radius:8px;background:transparent}
.yx-nav-jump:hover{background:var(--dsw-alias-interactive-bg-hover,#8882)}
@media(max-width:420px){.yx-nav-editor .yx-nav-row{gap:4px;padding-inline:5px}.yx-nav-editor .yx-nav-tools{gap:0}}
`;

    const copy = {
      title: ["设置菜单", "Settings menu"],
      jump: ["编辑菜单", "Edit menu"],
      help: ["拖动菜单项调整顺序，点名称改名，点图标更换样式。", "Drag to reorder, click a name to rename it, or click an icon to change it."],
      reset: ["恢复默认顺序", "Restore default order"], discard: ["取消修改", "Discard changes"],
      save: ["保存", "Save"], saving: ["保存中…", "Saving…"], saved: ["已保存", "Saved"],
      failed: ["保存失败。请重试。", "Save failed. Try again."],
      refused: ["宿主没有接受保存，修改仍保留。", "The host did not accept the save. Your edits were kept."],
      upToDate: ["已是最新，无需保存", "Already up to date"],
      kept: ["已保留冲突项的当前值", "Kept the current values for conflicting fields"],
      pending: ["有未保存的修改", "Unsaved changes"], loading: ["正在读取配置…", "Loading settings…"],
      unavailable: ["配置暂不可用", "Settings are unavailable"], readOnly: ["当前连接只可读取配置", "This connection is read-only"],
      empty: ["正在等待 DSH 注册设置菜单…", "Waiting for DSH to register settings…"],
      up: ["上移", "Move up"], down: ["下移", "Move down"], change: ["更换图标", "Change icon"],
      original: ["原图标", "Original icon"], custom: ["自定义图标", "Custom icon"],
      rename: ["改名", "Rename"], label: ["导航名称", "Menu name"], restoreName: ["恢复原名", "Restore original name"],
      inheritedName: ["恢复继承名称", "Restore inherited name"], done: ["完成", "Done"],
      blank: ["名称不能为空；也可以恢复默认名称。", "Enter a name, or use the restore option to clear the override."],
      review: ["有设置冲突", "Conflicting changes"],
      reviewHelp: ["这些字段在您编辑后也被修改了。请选择如何处理；其余修改照常保存。", "These fields changed after you edited them. Choose which values to keep. All other edits will be saved."],
      reviewAgain: ["配置又有变动，请核对最新值后再确认。", "Settings changed again. Review the latest values before confirming."],
      keep: ["保留当前值", "Keep current values"], overwrite: ["用我的修改覆盖", "Overwrite with my edits"],
      latest: ["当前已保存", "Currently saved"], desired: ["我的修改", "My edits"],
      clearOverride: ["我的修改（清除覆盖）", "My edit (clear override)"],
      order: ["顺序", "Order"], icon: ["图标", "Icon"], autoOrder: ["自动排序", "Automatic ordering"],
      on: ["开启", "On"], off: ["关闭", "Off"], defaultOrder: ["默认顺序", "Default order"], originalName: ["原名", "Original name"]
    };

    function useChinese(React, locale) {
      React.useSyncExternalStore(
        React.useCallback(listener => locale?.subscribe(listener) ?? (() => {}), [locale]),
        React.useCallback(() => locale?.getSnapshot().revision, [locale])
      );
      return (locale?.getLocale().active ?? navigator.language).toLowerCase().startsWith("zh");
    }

    function createJump(ctx) {
      const React = require("react");
      const h = React.createElement;
      const locale = ctx.get?.("locale");
      return function Jump({ subject }) {
        const zh = useChinese(React, locale);
        if (subject?.kind !== "bundle" || subject.pkg.name !== PACKAGE) return null;
        return h("button", { type: "button", className: "yx-nav-jump", onClick: (event) => {
          const title = event.currentTarget.closest("[data-plugin-detail]")?.querySelector(".yx-nav-editor h3");
          title?.scrollIntoView({ block: "start" });
          title?.focus({ preventScroll: true });
        } }, sprite("edit", 14), copy.jump[zh ? 0 : 1]);
      };
    }

    function createPanel(ctx, form) {
      const React = require("react");
      const h = React.createElement;
      const slots = ctx.slots;
      const locale = ctx.get?.("locale");
      const subscribe = listener => {
        const stops = [slots.subscribe(SECTION, listener), slots.subscribe(ICON, listener)];
        return () => stops.forEach(stop => stop());
      };
      const getVersion = () => `${slots.getVersion(SECTION)}:${slots.getVersion(ICON)}`;
      const readForm = () => form.getSnapshot();
      const subscribeForm = listener => form.subscribe(listener);
      let editor = { draft: new Map(), busy: false, feedback: "", reviewing: false };
      const listeners = new Set();
      const readEditor = () => editor;
      const subscribeEditor = listener => { listeners.add(listener); return () => listeners.delete(listener); };
      const updateEditor = fields => {
        editor = { ...editor, ...fields };
        for (const listener of listeners) listener();
      };
      let returnToIcon;

      class IconPreview extends React.Component {
        state = { failed: false };
        static getDerivedStateFromError() { return { failed: true }; }
        render() { return this.state.failed ? this.props.fallback : this.props.children; }
      }

      function originalIcon(row) {
        const fallback = sprite(nativeIconNames.get(row.id) ?? "settings");
        const entry = row.originalIcon;
        if (!entry) return fallback;
        return h(IconPreview, { key: slots.getVersion(ICON), fallback },
          h(RegisteredIcon, { entry }));
      }

      function RegisteredIcon({ entry }) {
        const t = entry.locale ? locale?.bind(entry.locale) : undefined;
        return h(entry.component, { t, ...entry.inject?.({}), size: 16, active: false });
      }

      function Panel({ view }) {
        React.useSyncExternalStore(subscribe, getVersion);
        const snapshot = React.useSyncExternalStore(subscribeForm, readForm);
        const { draft, busy, feedback, reviewing } = React.useSyncExternalStore(subscribeEditor, readEditor);
        const [selected, setSelected] = React.useState(returnToIcon);
        const [nameEdit, setNameEdit] = React.useState(null);
        const [drag, setDrag] = React.useState(null);
        const dragId = React.useRef(null);
        const reviewTitle = React.useRef(null);
        const pickerId = React.useId();
        const renameId = React.useId();
        React.useEffect(() => { returnToIcon = undefined; }, []);
        const zh = useChinese(React, locale);
        const t = key => copy[key][zh ? 0 : 1];
        const value = snapshot.value ?? {};
        const { safe, conflicts } = planOps(draft, snapshot);
        const previewState = previewOps([...safe, ...(reviewing ? [] : conflicts.map(item => item.op))]);
        const rows = menuRows(slots.entries(SECTION), slots.entries(ICON), snapshot, previewState);
        const disabled = busy || !writable(snapshot);
        const showReview = reviewing && conflicts.length > 0;
        const badName = invalidLabel(draft);
        const canReset = (value.autoOrder && !previewState.resetAuto)
          || [...previewState.edits.values()].some(edit => edit.order != null)
          || Object.keys(value.rules ?? {}).some(id => previewState.edits.get(id)?.order !== null
            && hasOverride(snapshot, ["rules", id, "order"]));
        const workspace = ctx.get?.("uiWorkspace");
        React.useEffect(() => { if (showReview) reviewTitle.current?.focus(); }, [showReview]);

        function update(next) {
          updateEditor({ draft: next, feedback: "", reviewing: false });
        }

        function edit(ops, startingView = snapshot) {
          if (!editor.busy) update(stageOps(editor.draft, startingView, ops));
        }

        function move(from, to) {
          const changes = moveOrders(rows, from, to);
          if (changes.length) edit(changes.map(([id, order]) => ruleOp(id, "order", order)));
        }

        async function save(review) {
          if (editor.busy || disabled || !editor.draft.size || invalidLabel(editor.draft) || (showReview && !review)) return;
          const pending = editor.draft;
          updateEditor({ busy: true, feedback: "saving" });
          try {
            const result = await commitDraft(form, pending, review);
            if (["saved", "kept", "upToDate"].includes(result)) updateEditor({ draft: new Map(), reviewing: false, feedback: result });
            else updateEditor({ reviewing: result !== "refused" || Boolean(review), feedback: result === "review" ? "" : result });
          } catch {
            updateEditor({ feedback: "failed" });
          } finally {
            updateEditor({ busy: false });
          }
        }

        function chooseIcon(row, icon) {
          edit([ruleOp(row.id, "icon", icon)]);
        }

        function openRename(row, button) {
          if (nameEdit?.id === row.id) { setNameEdit(null); return; }
          const key = opKey(["rules", row.id, "label"]);
          const previous = draft.get(key);
          setNameEdit({ id: row.id, key, text: previous?.op.value ?? row.label, previous, button, startingView: snapshot });
        }

        function closeRename() {
          nameEdit?.button.focus();
          setNameEdit(null);
        }

        function openPicker(row) {
          setSelected(selected === row.id ? undefined : row.id);
        }

        function askAgent(row) {
          returnToIcon = row.id;
          workspace.startSession(undefined, { prompt: iconPrompt(row, zh), whenDraftExists: "append" });
        }

        const button = (label, props, children = label) => h("button", {
          type: "button", ...props, title: label, "aria-label": label
        }, children);
        const square = (label, glyph, props) => button(label, { className: "yx-nav-square", ...props }, sprite(glyph));
        const preview = (row) => row.icon ? h(makeIcon(row.icon)) : originalIcon(row);
        const dropSide = event => {
          const rect = event.currentTarget.getBoundingClientRect();
          return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
        };
        const endDrag = () => { dragId.current = null; setDrag(null); };

        function rename(row) {
          const blank = !nameEdit.text.trim();
          const restore = fieldAt(snapshot.base, ["rules", row.id, "label"]) === undefined ? "restoreName" : "inheritedName";
          return h("div", { className: "yx-nav-rename", id: renameId },
            h("div", { className: "yx-nav-actions" },
              h("label", null, h("span", { className: "yx-nav-note" }, t("label")), h("input", {
                autoFocus: true, type: "text", value: nameEdit.text, disabled, dir: "auto",
                "aria-invalid": blank || undefined, "aria-describedby": blank ? `${renameId}-error` : undefined,
                onChange: event => {
                  const text = event.target.value;
                  setNameEdit({ ...nameEdit, text });
                  edit([ruleOp(row.id, "label", text)], nameEdit.startingView);
                },
                onKeyDown: event => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    const next = new Map(editor.draft);
                    if (nameEdit.previous) next.set(nameEdit.key, nameEdit.previous);
                    else next.delete(nameEdit.key);
                    update(next);
                    closeRename();
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    if (!blank) closeRename();
                  }
                }
              })),
              button(t(restore), { disabled: disabled || (!row.canRestoreLabel && !blank), onClick: () => {
                edit([ruleOp(row.id, "label", null)], nameEdit.startingView);
                closeRename();
              } }),
              button(t("done"), { disabled: disabled || blank, onClick: closeRename })),
            blank && h("p", { id: `${renameId}-error`, className: "yx-nav-note yx-nav-error" }, t("blank")));
        }

        function reviewValue(key, value, row) {
          if (key === "autoOrder") return t(value ? "on" : "off");
          if (key === "order") return value ?? t("defaultOrder");
          if (key === "label") return value || row?.originalLabel || t("originalName");
          if (!value) return row ? [h("span", { key: "icon" }, originalIcon(row)), t("original")] : t("original");
          return [h("span", { key: "icon" }, h(makeIcon(value))), typeof value === "string" ? value.replace(/^dsh:/, "") : t("custom")];
        }

        function reviewPanel() {
          return h("section", { className: "yx-nav-review", "aria-labelledby": `${renameId}-review` },
            h("h4", { id: `${renameId}-review`, ref: reviewTitle, tabIndex: -1 }, t("review")),
            h("p", { className: "yx-nav-note" }, t("reviewHelp")),
            h("ul", null, ...conflicts.map(({ op, latest, desired }) => {
              const [, id, field] = op.path;
              const key = field ?? "autoOrder";
              const row = rows.find(item => item.id === id);
              return h("li", { key: opKey(op.path) },
                h("strong", null, id ? `${row?.liveLabel ?? id} · ${t(key)}` : t(key)),
                h("dl", null, ...[["latest", latest.value], [op.op === "unset" ? "clearOverride" : "desired", desired]].map(([name, value]) =>
                  h("div", { key: name }, h("dt", { className: "yx-nav-note" }, t(name)), h("dd", { dir: "auto" }, reviewValue(key, value, row))))));
            })),
            h("div", { className: "yx-nav-actions" },
              button(t("keep"), { disabled, onClick: () => { setNameEdit(null); void save({ snapshot, overwrite: false }); } }),
              button(t("overwrite"), { disabled, onClick: () => { setNameEdit(null); void save({ snapshot, overwrite: true }); } })));
        }

        function picker(row) {
          const choices = palette.map(([glyph, cn, en]) => {
            const builtIn = ["credit-card", "bot", "star"].includes(glyph);
            if (!builtIn && !document.getElementById(spriteId(glyph))) return null;
            const spec = builtIn ? glyph : `dsh:${glyph}`;
            return button(zh ? cn : en, {
              key: spec, className: "yx-nav-square", "aria-pressed": row.icon === spec,
              disabled, onClick: () => chooseIcon(row, spec)
            }, h(makeIcon(spec)));
          });
          return h("div", { className: "yx-nav-picker", id: pickerId },
            h("div", { className: "yx-nav-palette" }, choices),
            h("div", { className: "yx-nav-actions" },
              button(t("original"), { disabled, "aria-pressed": !row.icon, onClick: () => chooseIcon(row, null) },
                [h("span", { key: "icon", "aria-hidden": true }, originalIcon(row)), t("original")]),
              workspace?.startSession && button(t("custom"), { disabled, onClick: () => askAgent(row) },
                [h("span", { key: "icon", "aria-hidden": true }, sprite("plus")), t("custom")])));
        }

        if (view && view !== "page") return null;
        const status = snapshot.status === "ready" ? (!snapshot.writable ? "readOnly" : !rows.length ? "empty" : "")
          : snapshot.status === "loading" ? "loading" : "unavailable";
        return h("section", { className: "yx-nav-editor" },
          h("style", null, panelCss),
          h("div", null, h("h3", { tabIndex: -1 }, t("title")), h("p", { className: "yx-nav-note" }, t("help"))),
          status && h("p", { className: "yx-nav-note", role: "status" }, t(status)),
          rows.length > 0 && h("ol", { className: "yx-nav-list", "aria-label": t("title") },
            ...rows.map((row, i) => h("li", { key: row.id, "data-menu-id": row.id, "data-drop": drag?.id === row.id ? drag.side : undefined },
              h("div", {
                className: "yx-nav-row",
                onDragOver: event => {
                  if (disabled || !dragId.current || dragId.current === row.id) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  const side = dropSide(event);
                  setDrag(old => old?.id === row.id && old.side === side ? old : { id: row.id, side });
                },
                onDragLeave: event => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDrag(old => old?.id === row.id ? null : old);
                },
                onDrop: event => {
                  if (disabled || !dragId.current) return;
                  event.preventDefault();
                  const from = rows.findIndex(item => item.id === dragId.current);
                  const target = i + (dropSide(event) === "after" ? 1 : 0);
                  move(from, from < target ? target - 1 : target);
                  endDrag();
                }
              },
              h("span", {
                className: "yx-nav-grip", "aria-hidden": true, draggable: !disabled,
                onDragStart: event => {
                  dragId.current = row.id;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", row.id);
                },
                onDragEnd: endDrag
              }, sprite("drag-handle")),
              button(`${t("change")} · ${row.label}`, {
                className: "yx-nav-square yx-nav-icon", disabled,
                "aria-expanded": selected === row.id, "aria-controls": selected === row.id ? pickerId : undefined,
                onClick: () => openPicker(row)
              }, preview(row)),
               h("button", { type: "button", className: "yx-nav-name-button", disabled, title: `${t("rename")} · ${row.label}`,
                 "aria-label": `${t("rename")} · ${row.label}`, "aria-expanded": nameEdit?.id === row.id,
                 "aria-controls": nameEdit?.id === row.id ? renameId : undefined,
                 onClick: event => openRename(row, event.currentTarget) },
                 h("span", { className: "yx-nav-name", dir: "auto" }, row.label), sprite("edit", 14)),
              h("span", { className: "yx-nav-tools" },
                square(`${t("up")} · ${row.label}`, "chevron-up", { disabled: disabled || i === 0, onClick: () => move(i, i - 1) }),
                square(`${t("down")} · ${row.label}`, "chevron-down", { disabled: disabled || i === rows.length - 1, onClick: () => move(i, i + 1) }))),
               nameEdit?.id === row.id && rename(row),
               selected === row.id && picker(row)))),
          showReview && reviewPanel(),
          h("div", { className: "yx-nav-actions" },
             button(t("reset"), { disabled: disabled || !canReset, onClick: () => {
               update(resetOrders(editor.draft, snapshot));
             } }),
             h("span", { className: `yx-nav-note${["failed", "refused", "reviewAgain"].includes(feedback) || badName ? " yx-nav-error" : ""}`, role: "status" },
               feedback ? t(feedback) : badName ? t("blank") : draft.size ? t("pending") : ""),
             draft.size > 0 && button(t("discard"), { disabled: busy, onClick: () => { setNameEdit(null); update(new Map()); } }),
             button(t("save"), { className: "yx-nav-primary", disabled: disabled || !draft.size || badName || showReview,
               onClick: () => { setNameEdit(null); void save(); } })));
      }
      return Panel;
    }

    const hook = globalThis.__DSH_SETTINGS_CUSTOMIZER_TEST__;
    if (hook !== undefined) Object.assign(hook, {
      createPolicy, makeIcon, project, install, bindConfig, menuRows, moveOrders, fieldState, ruleOp, stageOps, resetOrders,
      planOps, previewOps, commitDraft, iconPrompt, RULES, OFFICIAL, ICONS
    });

    return {
      inject: ["slots", "configForms"],
      apply(ctx) {
        const form = ctx.configForms.get("settings-customizer");
        ctx.effect(() => bindConfig(ctx.slots, form), "dsh-settings-customizer: personal configuration");
        ctx.slots.inject(CONFIG_SLOT, () => ctx.slots.register({
          name: CONFIG_SLOT, key: PACKAGE
        }, createPanel(ctx, form)));
        ctx.slots.inject(ACTION_SLOT, () => ctx.slots.register({
          name: ACTION_SLOT, id: PACKAGE
        }, createJump(ctx)));
      }
    };
  }
});
