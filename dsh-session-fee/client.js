window.__ModuleLoader__.load({
  id: "dsh-session-fee",
  factory(require) {
    const React = require("react");
    const ReactDOM = require("react-dom");
    const h = React.createElement;
    const NS = "session-fee";
    const CURRENCY_SYMBOLS = {
      CNY: "¥",
      USD: "$",
      EUR: "€",
      GBP: "£",
      JPY: "¥",
      KRW: "₩",
      HKD: "HK$",
      TWD: "NT$"
    };

    const zh = {
      "cost.aria": "Tokens 成本（按市价）：{cost}，点击查看明细",
      "cost.title": "Tokens 成本（按市价）",
      "cost.own": "主会话",
      "cost.route": "{route}（{names}）",
      "cost.sep": "、",
      "cost.unknownRoute": "未知模型",
      "cost.unknown": "{count} 次未定价，需在 prices.json 为 {route} 配价格",
      "cost.subagents.pill": "({amounts})",
      "cost.loading": "读取中",
      "cost.unavailable": "无数据",
      "cost.none": "未调用模型"
    };
    const en = {
      "cost.aria": "Token cost (market price): {cost}. Click for details",
      "cost.title": "Token cost (market price)",
      "cost.own": "Main session",
      "cost.route": "{route} ({names})",
      "cost.sep": ", ",
      "cost.unknownRoute": "Unknown model",
      "cost.unknown": "{count} unpriced: add {route} to prices.json",
      "cost.subagents.pill": "({amounts})",
      "cost.loading": "loading",
      "cost.unavailable": "no data",
      "cost.none": "no model calls"
    };

    const css = ".dshsc_anchor{min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));display:inline-flex}.dshsc_pill{box-sizing:border-box;border-radius:var(--dsw-radius-sm);max-width:min(460px,42vw);color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;background:0 0;border:none;cursor:pointer;align-items:center;gap:6px;padding:1px 8px;display:inline-flex}.dshsc_pill:hover,.dshsc_pill[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}.dshsc_pill svg{flex:none;width:14px;height:14px}.dshsc_label{text-overflow:ellipsis;min-width:0;overflow:hidden}[data-composer-dock]>span{order:1}[data-composer-dock] [data-composer-stat=cost]{order:2}.dshsc_panel{z-index:1100;box-sizing:border-box;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);width:max-content;min-width:min(300px,100vw - 24px);max-width:min(440px,100vw - 24px);max-height:min(70vh,560px);overflow:auto;backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-secondary);cursor:default;border:0;padding:16px;font-size:12px;line-height:18px;position:fixed}.dshsc_title{color:var(--dsw-alias-label-primary);justify-content:space-between;gap:16px;margin-bottom:8px;font-weight:500;display:flex}.dshsc_titleLabel{align-items:center;gap:6px;min-width:0;display:inline-flex}.dshsc_titleLabel svg{flex:none;width:14px;height:14px}.dshsc_titleValue{font-variant-numeric:tabular-nums;text-align:right}.dshsc_rule{border-top:.5px solid var(--dsw-alias-border-l2);margin:10px 0}.dshsc_rule:first-child{margin-top:0}.dshsc_details{color:var(--dsw-alias-label-tertiary);grid-template-columns:minmax(76px,1fr) max-content;gap:6px 16px;margin:0;display:grid}.dshsc_details dt,.dshsc_details dd{min-width:0;margin:0}.dshsc_details dt{overflow-wrap:anywhere}.dshsc_details dd{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}.dshsc_meta{grid-column:1/-1;overflow-wrap:anywhere;margin-top:-4px;color:var(--dsw-alias-label-tertiary);opacity:.85}.dshsc_details .dshsc_route{margin-top:-4px;color:var(--dsw-alias-label-tertiary);opacity:.85}.dshsc_details .dshsc_spaced{margin-top:6px}.dshsc_strong{color:var(--dsw-alias-label-secondary)}";

    function decimal(amount) {
      return amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function money(currency, amount) {
      return `${CURRENCY_SYMBOLS[currency] ?? `${currency} `}${decimal(amount)}`;
    }

    // Keep in sync with lib/model-id.js: the browser artifact has no Host imports.
    function pricingModelId(model) {
      const prefix = "~account:";
      if (!model.startsWith(prefix)) return model;
      const parts = model.slice(prefix.length).split(":");
      if (parts.length !== 2) return model;
      try {
        const account = decodeURIComponent(parts[0]);
        const underlying = decodeURIComponent(parts[1]);
        if (!account || !underlying) return model;
        if (`${prefix}${encodeURIComponent(account)}:${encodeURIComponent(underlying)}` !== model) return model;
        return underlying;
      } catch {
        return model;
      }
    }

    function routeName(segment, t) {
      if (segment.provider === "" && segment.model === "") return t("cost.unknownRoute");
      const model = pricingModelId(segment.model);
      return `${segment.provider}/${model.startsWith("~account:") ? t("cost.unknownRoute") : model}`;
    }

    /** Add one cost view's amounts into a currency → amount map (insertion order kept). */
    function addAmounts(sums, value) {
      for (const segment of value?.segments ?? []) {
        for (const entry of segment.amounts) sums.set(entry.currency, (sums.get(entry.currency) ?? 0) + entry.amount);
      }
      return sums;
    }

    const sumsText = (sums) => [...sums].map(([currency, amount]) => money(currency, amount)).join(" + ");
    const hasUnknown = (value) => (value?.segments ?? []).some((segment) => segment.unknownCalls > 0);
    /** Amounts of a cost view per currency, plus "--" when some calls are unpriced. */
    const viewText = (value) => [sumsText(addAmounts(new Map(), value)), hasUnknown(value) ? "--" : ""].filter((part) => part !== "").join(" + ");

    /** Display-only consecutive model runs; never rewrite the projection's account facts. */
    function displaySegments(value) {
      const segments = [];
      for (const source of value?.segments ?? []) {
        const model = pricingModelId(source.model);
        const previous = segments.at(-1);
        const currencies = (segment) => segment.amounts.map((entry) => entry.currency).sort().join("\0");
        const sameCurrency = previous !== void 0 && (previous.amounts.length === 0 || source.amounts.length === 0 || currencies(previous) === currencies(source));
        if (previous !== void 0 && previous.provider === source.provider && previous.model === model && sameCurrency) {
          previous.calls += source.calls;
          previous.unknownCalls += source.unknownCalls;
          previous.lastTime = source.lastTime;
          for (const [key, tokens] of Object.entries(source.usage)) previous.usage[key] = (previous.usage[key] ?? 0) + tokens;
          for (const amount of source.amounts) {
            const existing = previous.amounts.find((entry) => entry.currency === amount.currency);
            if (existing === void 0) previous.amounts.push({ ...amount });
            else existing.amount += amount.amount;
          }
          for (const name of source.rules) if (!previous.rules.includes(name)) previous.rules.push(name);
        } else {
          segments.push({ ...source, model, usage: { ...source.usage }, amounts: source.amounts.map((entry) => ({ ...entry })), rules: [...source.rules] });
        }
      }
      return segments;
    }

    /** "provider/model（price names）" for one model run. */
    function routeLabel(segment, t) {
      const route = routeName(segment, t);
      return segment.rules.length === 0 ? route : t("cost.route", { route, names: segment.rules.join(t("cost.sep")) });
    }

    /** Own segments in call order: one amount per model run, "--" where a run has unpriced calls. */
    function ownLabel(value) {
      const parts = [];
      for (const segment of displaySegments(value)) {
        for (const amount of segment.amounts) parts.push(money(amount.currency, amount.amount));
        if (segment.unknownCalls > 0) parts.push("--");
      }
      return parts.join(" + ");
    }

    /**
     * Walk the subagent tree below `rootId` (depth-first, catalog order) using the
     * client's per-session projection snapshots. External children are leaves
     * without a local log, so they are skipped.
     */
    function subagentTree(rootId, projectionsBySession) {
      const nodes = [];
      const seen = new Set([rootId]);
      const visit = (parentId, depth, top) => {
        const entries = projectionsBySession[parentId]?.values?.subagentCatalog;
        if (!Array.isArray(entries)) return;
        for (const entry of entries) {
          if (entry === null || typeof entry !== "object" || typeof entry.id !== "string" || entry.mode === "external" || seen.has(entry.id)) continue;
          seen.add(entry.id);
          const snapshot = projectionsBySession[entry.id];
          const node = {
            id: entry.id,
            label: typeof entry.label === "string" && entry.label !== "" ? entry.label : entry.id,
            depth,
            createdAt: typeof entry.createdAt === "number" ? entry.createdAt : void 0,
            top: top ?? entry.id,
            state: snapshot?.state,
            cost: snapshot?.values?.sessionCost
          };
          nodes.push(node);
          visit(entry.id, depth + 1, node.top);
        }
      };
      visit(rootId, 1, void 0);
      const sums = new Map();
      // One group per direct child (its whole subtree), placed by the child's spawn time.
      const groups = new Map();
      let unknown = false;
      let pending = 0;
      for (const node of nodes) {
        if (!groups.has(node.top)) groups.set(node.top, { createdAt: node.createdAt, sums: new Map() });
        if (node.cost === void 0) {
          pending += 1;
          continue;
        }
        addAmounts(sums, node.cost);
        addAmounts(groups.get(node.top).sums, node.cost);
        if (hasUnknown(node.cost)) unknown = true;
      }
      return { nodes, sums, groups: [...groups.values()], unknown, pending };
    }

    /** The own segment a subagent group joins: the run active at spawn time, else the nearest run in that currency. */
    function targetSegment(runs, createdAt, currency) {
      if (runs.length === 0) return null;
      let active = 0;
      if (createdAt !== void 0) runs.forEach((run, index) => {
        if (run.firstTime <= createdAt) active = index;
      });
      for (let distance = 0; distance < runs.length; distance += 1) {
        for (const index of distance === 0 ? [active] : [active - distance, active + distance]) {
          if (runs[index]?.sums.has(currency)) return runs[index];
        }
      }
      return null;
    }

    /**
     * Pill text. Outside the parentheses is the whole spend, one amount per own
     * model run joined by " + " (a subagent's cost is added to the run it was
     * spawned in); inside is the part of it spent by subagents, e.g.
     * "¥137.04 (¥30.62)" = ¥137.04 in total, of which ¥30.62 by subagents.
     * Inside the parentheses " + " only separates currencies.
     */
    function pillText(own, tree, t) {
      if (tree.nodes.length === 0) return ownLabel(own);
      const runs = displaySegments(own).map((segment) => ({
        firstTime: segment.firstTime,
        sums: addAmounts(new Map(), { segments: [segment] }),
        unknown: segment.unknownCalls > 0
      }));
      const extra = new Map();
      for (const group of tree.groups) {
        for (const [currency, amount] of group.sums) {
          const target = targetSegment(runs, group.createdAt, currency);
          const sums = target === null ? extra : target.sums;
          sums.set(currency, (sums.get(currency) ?? 0) + amount);
        }
      }
      const outside = [];
      for (const run of runs) {
        for (const [currency, amount] of run.sums) outside.push(money(currency, amount));
        if (run.unknown) outside.push("--");
      }
      for (const [currency, amount] of extra) outside.push(money(currency, amount));
      const inside = [...tree.sums].map(([currency, amount]) => money(currency, amount));
      if (tree.unknown) inside.push("--");
      if (inside.length === 0 && tree.pending > 0) inside.push("…");
      if (inside.length === 0) return outside.join(" + ");
      return [outside.join(" + "), t("cost.subagents.pill", { amounts: inside.join(" + ") })].filter((part) => part !== "").join(" ");
    }

    /**
     * Rows for the details panel: the main session, then each subagent
     * (indented by depth). An entry is its name and amount, then its model
     * run as "provider/model（price names）"; runs show their own amounts only
     * when the entry switched models. Kinds: entry, route, meta, rule.
     */
    function dialogRows(own, tree, t) {
      const rows = [];
      const entry = (label, value, indent, spaced) => {
        const segments = displaySegments(value);
        rows.push({ kind: "entry", label: indent + label, value: segments.length === 0 ? t("cost.none") : viewText(value), spaced });
        for (const segment of segments) {
          rows.push({ kind: "route", label: indent + routeLabel(segment, t), value: segments.length > 1 ? viewText({ segments: [segment] }) : "" });
          if (segment.unknownCalls > 0) rows.push({ kind: "meta", label: indent + t("cost.unknown", { count: segment.unknownCalls, route: routeName(segment, t) }) });
        }
      };
      entry(t("cost.own"), own, "", false);
      if (tree.nodes.length > 0) rows.push({ kind: "rule" });
      tree.nodes.forEach((node, index) => {
        const indent = "\u2003".repeat(node.depth - 1);
        if (node.cost !== void 0) return entry(node.label, node.cost, indent, index > 0);
        const loading = node.state === "loading" || node.state === "idle" || node.state === void 0;
        rows.push({ kind: "entry", label: indent + node.label, value: t(loading ? "cost.loading" : "cost.unavailable"), spaced: index > 0 });
      });
      return rows;
    }

    /** Panel title value: everything spent, per currency (own runs plus subagents). */
    function grandTotal(own, tree) {
      const all = addAmounts(new Map(), own);
      for (const [currency, amount] of tree.sums) all.set(currency, (all.get(currency) ?? 0) + amount);
      return sumsText(all);
    }

    /** A receipt (bill) with a torn edge, drawn on DSH's own icon grid (16px, 1px stroke, currentColor). */
    function CostIcon() {
      const line = { stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" };
      return h("svg", { viewBox: "0 0 16 16", fill: "none", strokeWidth: 1, "aria-hidden": true },
        h("path", { d: "M3.5 1.75H12.5V14.25L11 13.25L9.5 14.25L8 13.25L6.5 14.25L5 13.25L3.5 14.25Z", ...line }),
        h("path", { d: "M5.75 5H10.25", ...line }),
        h("path", { d: "M5.75 7.5H10.25", ...line }),
        h("path", { d: "M5.75 10H8.5", ...line }));
    }

    const PANEL_GAP = 8;
    const PANEL_MARGIN = 12;

    /** Open state, placement above the trigger (clamped to the viewport), and outside-click / Escape to close. */
    function useDialog() {
      const [open, setOpen] = React.useState(false);
      const [pos, setPos] = React.useState(null);
      const rootRef = React.useRef(null);
      const panelRef = React.useRef(null);
      React.useLayoutEffect(() => {
        if (!open) {
          setPos(null);
          return void 0;
        }
        const place = () => {
          const anchor = rootRef.current?.getBoundingClientRect();
          const panel = panelRef.current;
          if (anchor === void 0 || panel === null) return;
          const width = panel.offsetWidth;
          const height = panel.offsetHeight;
          const left = Math.min(Math.max(PANEL_MARGIN, anchor.left), window.innerWidth - width - PANEL_MARGIN);
          const above = anchor.top - PANEL_GAP - height;
          const top = above >= PANEL_MARGIN ? above : Math.min(anchor.bottom + PANEL_GAP, window.innerHeight - height - PANEL_MARGIN);
          setPos({ left: Math.max(PANEL_MARGIN, left), top: Math.max(PANEL_MARGIN, top) });
        };
        place();
        window.addEventListener("resize", place);
        window.addEventListener("scroll", place, true);
        return () => {
          window.removeEventListener("resize", place);
          window.removeEventListener("scroll", place, true);
        };
      }, [open]);
      React.useEffect(() => {
        if (!open) return void 0;
        const inside = (target) => target instanceof Node && (rootRef.current?.contains(target) === true || panelRef.current?.contains(target) === true);
        const onKeyDown = (event) => {
          if (event.key === "Escape") setOpen(false);
        };
        const onPointerDown = (event) => {
          if (!inside(event.target)) setOpen(false);
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("pointerdown", onPointerDown, true);
        return () => {
          document.removeEventListener("keydown", onKeyDown);
          document.removeEventListener("pointerdown", onPointerDown, true);
        };
      }, [open]);
      return { open, setOpen, rootRef, panelRef, pos };
    }

    function CostPanel({ own, tree, total, panelRef, pos, t }) {
      const rows = dialogRows(own, tree, t);
      const children = [];
      rows.forEach((row, index) => {
        if (row.kind === "rule") {
          children.push(h("div", { key: index, className: "dshsc_rule", style: { gridColumn: "1 / -1", margin: "4px 0" }, "aria-hidden": true }));
        } else if (row.kind === "meta" || row.kind === "route" && row.value === "") {
          children.push(h("div", { key: index, className: "dshsc_meta" }, row.label));
        } else {
          const className = row.kind === "route" ? "dshsc_route" : row.spaced ? "dshsc_strong dshsc_spaced" : "dshsc_strong";
          children.push(h("dt", { key: `${index}t`, className }, row.label), h("dd", { key: `${index}d`, className }, row.value));
        }
      });
      return h("div", {
        ref: panelRef,
        className: "dshsc_panel",
        role: "dialog",
        "aria-label": t("cost.title"),
        style: pos ?? { visibility: "hidden", left: 0, top: 0 }
      },
      h("div", { className: "dshsc_title" },
        h("span", { className: "dshsc_titleLabel" }, h(CostIcon), t("cost.title")),
        h("span", { className: "dshsc_titleValue" }, total)),
      h("div", { className: "dshsc_rule", "aria-hidden": true }),
      h("dl", { className: "dshsc_details" }, children));
    }

    const EMPTY = {};
    const noSessions = () => EMPTY;
    const selectProjections = (state) => state?.projectionsBySession ?? EMPTY;

    const CostPill = React.memo(function CostPill({ sessionId, useProjection, useSessions, refreshProjections, t }) {
      const own = useProjection("sessionCost");
      const projections = (useSessions ?? noSessions)(selectProjections);
      const tree = React.useMemo(() => subagentTree(sessionId, projections ?? EMPTY), [sessionId, projections]);
      const requested = React.useRef(new Set());
      React.useEffect(() => {
        if (typeof refreshProjections !== "function") return;
        for (const node of tree.nodes) {
          // Cold children are read once; running children then stream live frames.
          if (node.cost !== void 0 || node.state === "loading" || node.state === "ready" || requested.current.has(node.id)) continue;
          requested.current.add(node.id);
          Promise.resolve().then(() => refreshProjections(node.id)).catch(() => {});
        }
      }, [tree, refreshProjections]);
      const dialog = useDialog();
      const text = pillText(own, tree, t);
      if (text === "") return null;
      return h("span", {
        ref: dialog.rootRef,
        className: "dshsc_anchor",
        "data-composer-stat": "cost"
      }, h("button", {
        type: "button",
        className: "dshsc_pill",
        "aria-haspopup": "dialog",
        "aria-expanded": dialog.open,
        "aria-label": t("cost.aria", { cost: text }),
        onClick: () => dialog.setOpen(!dialog.open)
      }, h(CostIcon), h("span", { className: "dshsc_label" }, text)),
      dialog.open && typeof document !== "undefined"
        ? ReactDOM.createPortal(h(CostPanel, { own, tree, total: grandTotal(own, tree), panelRef: dialog.panelRef, pos: dialog.pos, t }), document.body)
        : null);
    });

    const words = {
      title:['模型价格','Model prices'], lead:['按原厂 API 刊例价估算，不使用套餐倍率。价格列依次为输入、缓存读取、缓存写入、输出；默认每百万 token。','Estimates use manufacturer API prices, not subscription rates. Columns: input, cache read, cache write and output; per million tokens unless noted.'], add:['新增模型','Add model'], edit:['编辑','Edit'], del:['删除','Delete'], save:['保存','Save'], cancel:['取消','Cancel'], vendor:['厂商','Vendor'], model:['模型','Model'], routes:['匹配路由（每行一个 provider/model）','Routes (one provider/model per line)'], input:['输入','Input'], cacheRead:['缓存读','Read'], cacheWrite:['缓存写','Write'], output:['输出','Output'], currency:['币种','Currency'], up:['上移','Move up'], down:['下移','Move down'], advanced:['高级：完整模型 JSON（条件、阶梯、别名）','Advanced: full model JSON (conditions, tiers, aliases)'], reload:['重新载入','Reload'], reset:['恢复默认','Reset changes'], askReset:['清除本页全部自定义价格和排序，恢复基础价格表？','Discard all page edits and ordering and revert to the base book?'], askDel:['从本表移除此模型？原厂目录若有同名模型仍会兜底。','Remove this entry? The official catalog may still provide a fallback price.'], saved:['已保存','Saved'], loading:['正在读取价格表…','Loading prices…'], filter:['筛选厂商或模型','Filter vendors or models'], none:['没有匹配的模型','No matching models'], details:['规则明细','Rule details'], tier:['提示 token 超过','Prompt tokens above'], missing:['请填写厂商、模型、路由及有效单价。','Enter vendor, model, route and valid prices.'], conflict:['价格表已在别处更新。请保留草稿，再重新载入。','Prices changed elsewhere. Copy your draft before reloading.'], unit:['计价单位（token）','Unit (tokens)'], confirm:['确认','Confirm'], custom:['个人价格表','Personal price book']
    };
    Object.assign(words, {
      lead:['原厂 API 单价 · 默认每百万 token','Manufacturer API rates · per million tokens by default'],
      base:['基础价','Base price'], other:['其他时段','Other times'], more:['其他价格','Other prices'],
      tiers:['长上下文价格','Long-context prices'], schedule:['分时价格','Scheduled prices'], after:['起','onward'], before:['之前','before'], week:['周一至周五','Monday–Friday'], days:['星期','Weekdays'], except:['不含','Except'], dates:['仅限','Only'], holidays:['中国法定节假日','Chinese public holidays'],
      fallback:['其余情况','Otherwise'], long:['单次提示 token 超过','Prompt tokens above'], inherit:['沿用上档','Use base rate'],
      identity:['模型信息与路由','Model identity and routes'], modelId:['模型 ID（例如 glm-5.4）','Model ID (e.g. glm-5.4)'], optional:['可留空','Optional'],
      sort:['调整顺序','Reorder'], done:['完成排序','Finish ordering'], unitInfo:['计价设置','Currency and unit'], addHere:['＋ 模型','+ Model'],
      ruleHint:['特殊价格只在下列条件成立时使用。','These rates apply only under the conditions shown.'], tierHint:['整次请求均用该档价格；留空的单价沿用基础价。','Applies to the entire request; blank rates inherit the base price.'],
      advanced:['高级：编辑配置文本','Advanced: edit configuration text'], blank:['留空表示未定价，0 表示免费。','Blank means unknown; zero means free.'], choose:['选择要修改的价格','Choose a rate to edit'], standard:['常规长度','Standard length'], catalogue:['按原厂目录查价','Manufacturer catalog'], all:['其他设置','Other settings']
    });
    for (const [k,[z,e]] of Object.entries(words)){zh['editor.'+k]=z;en['editor.'+k]=e;}
    const buckets=['input','cacheRead','cacheWrite','output'];
    const ec =       '.scbook{color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;min-width:0}.scbook *{box-sizing:border-box}.scbook h3,.scbook h4,.scbook p{margin:0}.scbook .muted{color:var(--dsw-alias-label-secondary);font-size:12px}.scbook .bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0}.scbook .grow{flex:1;min-width:0;overflow-wrap:anywhere}.scbook button,.scbook input,.scbook textarea{font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-3);padding:4px 8px}.scbook input,.scbook textarea{max-width:100%;width:100%}.scbook button{cursor:pointer}.scbook button:hover{background:var(--dsw-alias-interactive-bg-hover)}.scbook button:disabled{opacity:.35;cursor:default}.scbook .group{margin-top:16px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:6px}.scbook .item{padding:6px 0;border-top:1px solid var(--dsw-alias-border-l2)}.scbook .rates{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;font-variant-numeric:tabular-nums}.scbook .rates span,.scbook .rates label{min-width:0;overflow-wrap:anywhere}.scbook .form{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:10px;margin:6px 0}.scbook label{display:block}.scbook textarea{resize:vertical}.scbook summary{cursor:pointer}.scbook pre{white-space:pre-wrap;overflow-wrap:anywhere}.scbook .err{color:var(--dsw-alias-label-error)}.scbook [role=status]{min-height:1em}.scbook [aria-busy=true]{opacity:.7}';
    // Select the currently applicable date-only tariff. Do not guess weekday/holiday conditions.
    function previewIndex(rules, now = Date.now()) {
      const idx = rules.findIndex(r => !r.when || (Object.keys(r.when).every(k=>['from','to','timeZone'].includes(k)) &&
        (!r.when.from || now>=Date.parse(r.when.from)) && (!r.when.to || now<Date.parse(r.when.to))));
      return idx>=0 ? idx : 0;
    }
    function whenText(w, tr) {
      if (!w) return tr('fallback');
      const date = s => s.replace('T',' ').replace(/:00(?=[+-]|Z$)/, '').replace(/([+-]\d\d:\d\d|Z)$/, ' UTC$1').replace('UTCZ','UTC');
      const labels = a => a.map(x=>x==='@cn-holidays'?tr('holidays'):x).join(', ');
      return [w.from && date(w.from)+' '+tr('after'), w.to && date(w.to)+' '+tr('before'),
        w.weekdays && (w.weekdays.join(',')==='1,2,3,4,5'?tr('week'):tr('days')+' '+w.weekdays.join(', ')),
        w.intervals?.map(i=>i.start+'–'+i.end).join(' / '), w.dates && tr('dates')+' '+labels(w.dates), w.excludeDates && tr('except')+' '+labels(w.excludeDates), w.timeZone].filter(Boolean).join(' · ');
    }
    function cleanRates(model) {
      const result=structuredClone(model);
      const numeric=(row,k,optional)=>{if(row[k]===undefined)return;if(row[k]===''&&optional){delete row[k];return;}
        const n=Number(row[k]);if(row[k]===''||!Number.isFinite(n)||n<0)throw Error('invalid');row[k]=n;};
      for(const r of result.rules||[]){for(const k of buckets)numeric(r,k,k.startsWith('cache'));numeric(r,'unit',false);
        for(const t of r.tiers||[]){for(const k of buckets)numeric(t,k,true);numeric(t,'above',false);}}
      return result;
    }
    const editorLayout =       '.scbook .group{margin:20px 0;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:0;overflow:hidden}.scbook .vendorHead{padding:10px 14px;background:var(--dsw-alias-bg-layer-3);margin:0}.scbook .vendorHead h4{font-size:15px;font-weight:650}.scbook .vendorHead small{font-size:12px;font-weight:400;margin-inline-start:8px}.scbook .children{margin:8px 14px 12px 24px;border-inline-start:2px solid var(--dsw-alias-border-l2);padding-inline-start:14px}.scbook .item{padding:9px 0}.scbook .item:first-child{border-top:none}.scbook .rateGrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;font-variant-numeric:tabular-nums}.scbook .rateGrid small{display:block;color:var(--dsw-alias-label-secondary)}.scbook .form{margin:8px 0;padding:14px;background:var(--dsw-alias-bg-layer-3)}.scbook .form label{margin:6px 0}.scbook .form details,.scbook .special{margin-top:8px}.scbook .form select{max-width:100%;font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-3);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:5px}.scbook .primary{font-weight:600;color:var(--dsw-alias-label-primary);border:1px solid currentColor}.scbook .special summary{width:fit-content;color:var(--dsw-alias-label-secondary)}.scbook .band{padding:8px 0}.scbook .tools{margin-top:12px}.scbook button:focus-visible,.scbook summary:focus-visible{outline:2px solid currentColor;outline-offset:2px}@media(max-width:600px){.scbook .children{margin-inline:12px;padding-inline-start:10px}.scbook .form .rates{grid-template-columns:repeat(2,minmax(0,1fr))}}';
    const pretty=m=>JSON.stringify(m,null,2);
    function PriceEditor({t}) {
      const tr=k=>t('editor.'+k);
      const [data,setData]=React.useState(null),[err,error]=React.useState(''),[busy,working]=React.useState(false),[msg,notice]=React.useState(''),[filter,search]=React.useState(''),[draft,edit]=React.useState(null),[confirm,ask]=React.useState(null);
      const lock=React.useRef(false);
      async function request(cmd){if(lock.current)return;lock.current=true;working(true);error('');notice('');try{
        const res=await fetch('./session-fee/price-editor',{credentials:'same-origin',cache:'no-store',...(cmd?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...cmd,revision:data.revision})}:{})});
        const json=await res.json();if(!res.ok)throw Error(res.status===409?tr('conflict'):json.error||String(res.status));setData(json);edit(null);ask(null);if(cmd)notice(tr('saved'));
      }catch(e){error(e.message);}finally{lock.current=false;working(false);}}
      React.useEffect(()=>{void request();},[]);
      const [sorting,sort]=React.useState(false),[rateIndex,setRateIndex]=React.useState(0);
      const btn=(label,fn,disabled=false,aria=label,cls)=>h('button',{type:'button',className:cls,onClick:fn,disabled:busy||disabled,'aria-label':aria,title:aria},label);
      function start(row,vendor){
        ask(null);error('');notice('');sort(false);
        const model=structuredClone(row?.model||{name:'',match:[''],rules:[{currency:'CNY',input:'',output:''}]});
        setRateIndex(previewIndex(model.rules||[]));edit({id:row?.id??null,vendor:vendor||'',anchor:row?null:(vendor||null),model,raw:null});
      }
      function fld(label,value,change,type='text',opts={}){return h('label',{key:label},label,h('input',{type,value:value??'',disabled:busy,onChange:e=>change(e.target.value),...opts}));}
      const nameOf=m=>m.name||m.match[0];
      const rateName=(m,r)=>r.name&&r.name!==m.name?r.name:(r.when?whenText(r.when,tr):tr('base'));
      const unit=r=>r.currency+' / '+Number(r.unit||1000000).toLocaleString()+' token';
      function rates(row,base){return h('div',{className:'rateGrid'},buckets.map(k=>h('span',{key:k},h('small',null,tr(k)),row[k]??base?.[k]??'—')));}
      const threshold=n=>tr('long')+' '+Number(n).toLocaleString();
      function cardPrice(m){
        if(m.catalog)return h('span',{className:'muted'},tr('catalogue')+' · '+m.catalog);
        const idx=previewIndex(m.rules),base=m.rules[idx];if(!base)return null;
        const special=m.rules.length>1||m.rules.some(r=>r.when||r.tiers?.length);
        return h(React.Fragment,null,h('small',{className:'muted'},unit(base)+(m.rules.length>1?' · '+rateName(m,base):'')),rates(base),special&&h('details',{className:'special'},h('summary',null,tr(m.rules.length>1||base.when?'schedule':'tiers')),m.rules.map((r,i)=>h('div',{className:'band',key:i},(m.rules.length>1||r.when)&&h(React.Fragment,null,h('strong',null,rateName(m,r)),h('p',{className:'muted'},whenText(r.when,tr)+' · '+unit(r)),rates(r)),r.tiers?.map(tier=>h('div',{key:tier.above,className:'band'},h('strong',null,threshold(tier.above)),rates(tier,r)))))));
      }
      const form=d=>{
        const m=d.model,r=m.rules?.[rateIndex];const change=(k,v)=>edit({...d,model:{...m,[k]:v}});
        const update=patch=>change('rules',m.rules.map((a,i)=>i===rateIndex?{...a,...patch}:a));
        const setTier=(i,k,v)=>update({tiers:r.tiers.map((tier,j)=>j===i?{...tier,[k]:v}:tier)});
        const submit=()=>{try{let model=d.raw===null?cleanRates(m):JSON.parse(d.raw);
          model.match=model.match.map(s=>s.trim()).filter(Boolean).map(id=>id.includes('/')?id:'*/'+id);
          if(!model.name?.trim()||!d.vendor.trim()||!model.match.length)throw Error('invalid');
          void request({action:'save',id:d.id,vendor:d.vendor,model});}catch(e){error(e.message==='invalid'?tr('missing'):e.message);}};
        const identity=h(React.Fragment,null,fld(tr('model'),m.name,v=>change('name',v)),fld(tr('vendor'),d.vendor,v=>edit({...d,vendor:v}),'text',{list:'scbook-vendors'}),h('datalist',{id:'scbook-vendors'},data.groups.map(g=>h('option',{key:g.vendor,value:g.vendor}))),h('label',null,tr(d.id?'routes':'modelId'),h('textarea',{rows:d.id?2:1,value:m.match.join('\n'),onChange:e=>change('match',e.target.value.split('\n'))})));
        const inputs=(row,onChange,inherit)=>h('div',{className:'rates'},buckets.map(k=>fld(tr(k),row[k],v=>onChange(k,v),'number',{min:0,step:'any',placeholder:inherit?String(r[k]??'—'):k.startsWith('cache')?'—':''})));
        const controls=h('div',{className:'bar tools'},btn(tr('save'),submit,false,tr('save'),'primary'),btn(tr('cancel'),()=>{edit(null);error('');}),d.id&&btn(tr('del'),()=>{edit(null);ask({action:'delete',id:d.id});},false,tr('del')+' · '+nameOf(m)));
        return h('div',{className:'form'},h('strong',null,d.id?tr('edit')+' · '+nameOf(m):tr('add')),d.raw!==null?h('label',null,tr('advanced'),h('textarea',{rows:12,value:d.raw,onChange:e=>edit({...d,raw:e.target.value})})):h(React.Fragment,null,!d.id&&identity,m.rules?.length>1&&h('label',null,tr('choose'),h('select',{value:rateIndex,onChange:e=>setRateIndex(Number(e.target.value))},m.rules.map((item,i)=>h('option',{key:i,value:i},rateName(m,item)+' · '+whenText(item.when,tr))))),r&&h(React.Fragment,null,h('p',{className:'muted'},unit(r)),inputs(r,(k,v)=>update({[k]:v}),false),h('p',{className:'muted'},tr('blank')),r.tiers?.length>0&&h('details',null,h('summary',null,tr('tiers')),h('p',{className:'muted'},tr('tierHint')),r.tiers.map((tier,i)=>h('div',{className:'band',key:i},fld(tr('long'),tier.above,v=>setTier(i,'above',v),'number',{min:1,step:1}),inputs(tier,(k,v)=>setTier(i,k,v),true)))),h('details',{open:!d.id||undefined},h('summary',null,tr('unitInfo')),fld(tr('currency'),r.currency,v=>update({currency:v.toUpperCase()})),fld(tr('unit'),r.unit??1000000,v=>update({unit:v}),'number',{min:1}))),d.id&&h('details',null,h('summary',null,tr('identity')),identity),h('details',null,h('summary',null,tr('all')),btn(tr('advanced'),()=>{try{edit({...d,raw:pretty(cleanRates(m))});}catch{error(tr('missing'));}}))),err&&h('p',{className:'err',role:'alert'},err),controls);
      };
      const arrow=(v,i,n,props)=>sorting&&[-1,1].map(delta=>h(React.Fragment,{key:delta},btn(delta===-1?'↑':'↓',()=>request({action:'move',...props,delta}),!!filter||(delta===-1?i===0:i===n-1),tr(delta===-1?'up':'down')+' · '+v)));
      const prompt=()=>h('div',{className:'bar'},h('span',null,tr(confirm.action==='reset'?'askReset':'askDel')),btn(tr('confirm'),()=>request(confirm)),btn(tr('cancel'),()=>ask(null)));
      const q=filter.trim().toLowerCase();let count=0;const locked=!!draft||!!confirm;
      return h('section',{className:'scbook','aria-label':tr('title')},h('style',null,ec+editorLayout),h('h3',null,tr('title')),h('p',{className:'muted'},tr('lead')),h('div',{className:'bar tools'},h('div',{className:'grow'},h('input',{value:filter,placeholder:tr('filter'),'aria-label':tr('filter'),disabled:locked||sorting,onChange:e=>search(e.target.value)})),btn(tr('add'),()=>start(null,''),!data||locked||sorting),btn(tr(sorting?'done':'sort'),()=>sort(!sorting),!data||locked||!!filter)),draft?.id===null&&!draft.anchor&&form(draft),err&&!draft&&h('p',{className:'err',role:'alert'},err),err&&btn(tr('reload'),()=>request()),h('p',{role:'status',className:'muted'},!data&&!err?tr('loading'):msg),
        data?.groups.map((g,gi)=>{const rows=g.rows.filter(r=>(g.vendor+' '+nameOf(r.model)+' '+r.model.match.join(' ')).toLowerCase().includes(q));if(!rows.length)return null;count+=rows.length;
          return h('section',{className:'group',key:g.vendor},h('div',{className:'bar vendorHead'},h('h4',{className:'grow'},g.vendor,h('small',{className:'muted'},g.rows.length)),arrow(g.vendor,gi,data.groups.length,{level:'vendor',vendor:g.vendor}),!sorting&&btn(tr('addHere'),()=>start(null,g.vendor),locked,tr('add')+' · '+g.vendor)),h('div',{className:'children'},draft?.id===null&&draft.anchor===g.vendor&&form(draft),rows.map((r,i)=>{const m=r.model,n=nameOf(m);return h('div',{className:'item',key:r.id},h('div',{className:'bar'},h('strong',{className:'grow'},n),arrow(n,i,rows.length,{level:'model',id:r.id}),!sorting&&draft?.id!==r.id&&btn(tr('edit'),()=>start(r,g.vendor),locked,tr('edit')+' · '+n)),draft?.id===r.id?form(draft):cardPrice(m),confirm?.id===r.id&&prompt());})));}),data&&!count&&h('p',null,tr('none')),data&&h('details',{className:'tools'},h('summary',null,tr('all')),btn(tr('reset'),()=>ask({action:'reset'}),locked||sorting),confirm?.action==='reset'&&prompt()));
    }

    const testHook = globalThis.__DSH_SESSION_COST_TEST__;
    if (testHook !== void 0) Object.assign(testHook, { subagentTree, pillText, dialogRows, grandTotal, ownLabel, displaySegments, pricingModelId, previewIndex, whenText, cleanRates, zh, en });

    return {
      inject: ["slots", "locale", "sessions"],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-session-fee: dictionaries");
        ctx.effect(() => {
          if (typeof document === "undefined") return void 0;
          const style = document.createElement("style");
          style.dataset.plugin = "dsh-session-fee";
          style.textContent = css;
          document.head.appendChild(style);
          return () => style.remove();
        }, "dsh-session-fee: styles");
        const actions = () => ({
          refreshProjections(sessionId) {
            return ctx.sessions.refreshProjections(sessionId);
          }
        });
        ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({name:"plugins.bundle.config", key:"dsh-session-fee", locale:NS}, PriceEditor));
        ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
          name: "conversation.composer.dock",
          id: "cost",
          order: 2,
          locale: NS,
          inject: actions
        }, CostPill));
      }
    };
  }
});
