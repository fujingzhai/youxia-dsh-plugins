import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

function load() {
  const hook = {};
  let plugin;
  vm.runInNewContext(readFileSync(new URL("../client.js", import.meta.url), "utf8"), {
    window: { __ModuleLoader__: { load: ({ id, factory }) => {
      assert.equal(id, "dsh-settings-customizer");
      plugin = factory(name => {
        assert.equal(name, "react");
        return { Component: class {}, useSyncExternalStore: (_, read) => read(), createElement: (type, props, ...children) => ({ type, props, children }) };
      });
    } } },
    globalThis: { __DSH_SETTINGS_CUSTOMIZER_TEST__: hook }, setTimeout, clearTimeout
  });
  return { ...hook, plugin };
}

// 模拟官方台账：同 id 同 priority 拒绝注册，低 priority 遮蔽，先声明才可注册。
function ledger({ declared = true, batched = false } = {}) {
  const records = new Map();
  const injections = new Map();
  const spec = name => {
    if (!records.has(name)) records.set(name, { entries: [], listeners: new Set(), version: 0, declared });
    return records.get(name);
  };
  function notify(name) {
    const record = spec(name);
    record.version++;
    const emit = () => { for (const fn of [...record.listeners]) fn(); };
    if (batched) queueMicrotask(emit);
    else emit();
  }
  const slots = {
    entries: name => spec(name).entries,
    getVersion: name => spec(name).version,
    subscribe(name, fn) {
      spec(name).listeners.add(fn);
      return () => spec(name).listeners.delete(fn);
    },
    inject(name, callback) {
      const item = { callback, stop: undefined };
      if (!injections.has(name)) injections.set(name, new Set());
      injections.get(name).add(item);
      if (spec(name).declared) item.stop = callback();
      return () => {
        injections.get(name).delete(item);
        if (typeof item.stop === "function") item.stop();
      };
    },
    register(options, component) {
      const { name } = options;
      const record = spec(name);
      assert.ok(record.declared, `${name} must be declared`);
      assert.equal(record.entries.some(entry => entry.options.id === options.id
        && (entry.options.priority ?? 0) === (options.priority ?? 0)), false, "duplicate priority");
      const entry = { component, children: options.children, module: options.module, options: Object.fromEntries(["id", "key", "order", "label", "priority"]
        .filter(key => options[key] !== undefined).map(key => [key, options[key]])) };
      record.entries = [...record.entries, entry].sort((a, b) =>
        (a.options.priority ?? 0) - (b.options.priority ?? 0) || (a.options.order ?? 0) - (b.options.order ?? 0));
      notify(name);
      return () => {
        if (!record.entries.includes(entry)) return;
        record.entries = record.entries.filter(row => row !== entry);
        notify(name);
      };
    }
  };
  return {
    slots,
    declare(name) {
      spec(name).declared = true;
      for (const item of injections.get(name) ?? []) item.stop = item.callback();
    },
    collapse(name) {
      spec(name).declared = false;
      for (const item of injections.get(name) ?? []) {
        if (typeof item.stop === "function") item.stop();
        item.stop = undefined;
      }
      spec(name).entries = [];
      notify(name);
    },
    entries: name => slots.entries(name),
    winner: id => slots.entries("settings.section.icon").find(entry => entry.options.id === id)
  };
}
const SECTION = "settings.section";
const ICON = "settings.section.icon";
const noop = () => null;
function section(slots, id, order = 0, label = id) {
  return slots.register({ name: SECTION, id, order, label }, noop);
}

const { install: installCore, project, makeIcon, RULES } = load();
const SAMPLE_RULES = {
  "sample-billing": { order: 30 },
  "sample-code": { order: 31 },
  "sample-chat": { order: 32 }
};
const install = (slots, rules = SAMPLE_RULES, options = { autoOrder: true }) => installCore(slots, rules, options);

test("默认不改名称和图标，示例账单 → 示例编程 → 示例通信保持原排序", () => {
  const { slots, entries } = ledger();
  const originalIcon = () => "original";
  slots.register({ name: ICON, id: "sample-code" }, originalIcon);
  for (const [id, order] of [["account", -1], ["general", 0], ["models", 10], ["plugins", 15],
    ["sample-code", 15], ["agent-presets", 20], ["sample-chat", 21], ["sample-billing", 90], ["archived-sessions", 100]]) {
    section(slots, id, order);
  }
  install(slots);
  assert.deepEqual(Array.from(project(entries(SECTION)), row => row.id), [
    "account", "general", "models", "plugins", "agent-presets", "sample-billing", "sample-code", "sample-chat", "archived-sessions"
  ]);
  assert.equal(entries(SECTION).find(entry => entry.options.id === "sample-code").options.label, "sample-code");
  assert.equal(entries(ICON)[0].component, originalIcon);
});

test("先装入时，后来的新插件从 40 顺排，官方项不动", () => {
  const { slots, entries } = ledger();
  install(slots);
  for (const [id, order] of [["plugins", 15], ["sample-code", 15], ["future-plugin", 5], ["other", -100], ["agent-presets", 20]]) {
    section(slots, id, order);
  }
  assert.deepEqual(Array.from(project(entries(SECTION)), row => `${row.id}:${row.order}`), [
    "plugins:15", "agent-presets:20", "sample-code:31", "future-plugin:40", "other:41"
  ]);
});

test("覆盖先注册及后注册的名称，保留页面组件与传入配置", () => {
  const { slots, entries } = ledger();
  const label = () => "原始本地化名称";
  const options = { name: SECTION, id: "sample-billing", order: 90, label };
  slots.register(options, noop);
  install(slots, { "sample-billing": { order: 30, label: "订阅管理" }, "sample-code": { order: 31, label: "编程模型" } });
  section(slots, "sample-code", 15, "示例编程");
  assert.equal(entries(SECTION).find(entry => entry.options.id === "sample-billing").options.label, "订阅管理");
  assert.equal(entries(SECTION).find(entry => entry.options.id === "sample-code").options.label, "编程模型");
  assert.equal(entries(SECTION)[0].component, noop);
  assert.equal(options.label, label);
  assert.equal(options.order, 90);
});

test("显式规则也可覆盖官方页；不影响其他槽位", () => {
  const { slots, entries } = ledger();
  install(slots, { general: { label: "通用", order: -5 } });
  section(slots, "general", 0);
  slots.register({ name: "settings.plugins.tab", id: "general", order: 2, label: "原样" }, noop);
  assert.equal(entries(SECTION)[0].options.label, "通用");
  assert.equal(entries(SECTION)[0].options.order, -5);
  assert.equal(entries("settings.plugins.tab")[0].options.label, "原样");
});

test("名称支持原生本地化函数，且空字符串、order=0 有效", () => {
  const { slots, entries } = ledger();
  const label = () => "本地化覆盖";
  install(slots, { "sample-code": { label, order: 0 }, "sample-billing": { label: "" } });
  section(slots, "sample-code", 15);
  section(slots, "sample-billing", 90);
  assert.equal(entries(SECTION).find(row => row.options.id === "sample-code").options.label, label);
  assert.equal(entries(SECTION).find(row => row.options.id === "sample-code").options.order, 0);
  assert.equal(entries(SECTION).find(row => row.options.id === "sample-billing").options.label, "");
});

test("重注册或切换语言后仍使用覆盖值", () => {
  const { slots, entries } = ledger();
  install(slots, { "sample-code": { order: 31, label: "编程模型" } });
  const dispose = section(slots, "sample-code", 15, "示例编程");
  dispose();
  section(slots, "sample-code", 15, "示例编程 English");
  assert.equal(entries(SECTION)[0].options.label, "编程模型");
  assert.equal(entries(SECTION)[0].options.order, 31);
});

test("图标先注册、后注册、无原图标均可覆盖，低优先级原图标也能压住", () => {
  for (const before of [true, false]) {
    const { slots, winner } = ledger();
    const old = () => "old";
    if (before) slots.register({ name: ICON, id: "sample-code", priority: -3 }, old);
    const stop = install(slots, { "sample-code": { icon: "code" }, "sample-billing": { icon: "credit-card" } });
    if (!before) slots.register({ name: ICON, id: "sample-code", priority: -3 }, old);
    assert.notEqual(winner("sample-code").component, old);
    assert.equal(winner("sample-code").options.priority, -3);
    assert.ok(winner("sample-billing"));
    stop();
    assert.equal(winner("sample-code").component, old);
    assert.equal(winner("sample-billing"), undefined);
  }
});

test("后来的图标与覆盖项 priority 相同，不产生同 id 注册冲突", () => {
  const { slots, winner } = ledger();
  const stop = install(slots, { "sample-code": { icon: "code" } });
  const original = () => "original";
  slots.register({ name: ICON, id: "sample-code", priority: -1 }, original);
  assert.equal(winner("sample-code").options.priority, -1);
  assert.notEqual(winner("sample-code").component, original);
  stop();
  assert.equal(winner("sample-code").component, original);
});

test("图标声明晚于插件，声明销毁重建后重新挂载", () => {
  const { slots, declare, collapse, entries } = ledger({ declared: false });
  install(slots, { "sample-code": { label: "编程模型", icon: "code" } });
  assert.equal(entries(ICON).length, 0);
  declare(SECTION);
  section(slots, "sample-code", 15);
  declare(ICON);
  assert.equal(entries(ICON).length, 1);
  collapse(ICON);
  declare(ICON);
  assert.equal(entries(ICON).length, 1);
  assert.equal(entries(SECTION)[0].options.label, "编程模型");
});

test("卸载还原原始 order 和 label，恢复注册方法且不留下临时项", () => {
  const { slots, entries } = ledger();
  const originalRegister = slots.register;
  const label = () => "示例编程";
  section(slots, "sample-code", 15, label);
  const stop = install(slots, { "sample-code": { order: 31, label: "编程模型" } });
  section(slots, "new-plugin", 1);
  stop();
  stop();
  assert.equal(slots.register, originalRegister);
  assert.equal(entries(SECTION).find(row => row.options.id === "sample-code").options.label, label);
  assert.equal(entries(SECTION).find(row => row.options.id === "sample-code").options.order, 15);
  assert.equal(entries(SECTION).find(row => row.options.id === "new-plugin").options.order, 1);
  assert.equal(entries(SECTION).length, 2);
});

test("卸载时不覆盖别人后来修改的字段；原来缺失的字段恢复缺失", () => {
  const { slots, entries } = ledger();
  slots.register({ name: SECTION, id: "sample-code" }, noop);
  const stop = install(slots, { "sample-code": { label: "编程模型" } });
  entries(SECTION)[0].options.label = "后来修改";
  stop();
  assert.equal(entries(SECTION)[0].options.label, "后来修改");
  assert.equal(Object.hasOwn(entries(SECTION)[0].options, "order"), false);
});

test("原生注册方法从不被替换，重复安装不叠加；卸载后可以再次安装", () => {
  const { slots, entries } = ledger();
  const original = slots.register;
  const stop = install(slots);
  const register = slots.register;
  assert.equal(original,register);
  install(slots)();
  assert.equal(slots.register, register);
  stop();
  install(slots);
  section(slots, "sample-code", 15);
  assert.equal(entries(SECTION)[0].options.order, 31);
});

test("微任务合并通知不会无限刷新或遗留空项", async () => {
  const { slots, entries } = ledger({ batched: true });
  section(slots, "sample-code", 15);
  const stop = install(slots, { "sample-code": { order: 31, label: "编程模型", icon: "code" } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(entries(SECTION).length, 1);
  assert.equal(entries(ICON).length, 1);
  assert.ok(slots.getVersion(SECTION) < 10);
  stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(entries(ICON).length, 0);
});

test("内置图标、SVG 路径和自定义组件，均接收 size，继承主题颜色", () => {
  const element = makeIcon("code")({ size: 20, active: true });
  assert.equal(element.type, "svg");
  assert.equal(element.props.width, 20);
  assert.equal(element.props.stroke, "currentColor");
  assert.equal(element.props.strokeWidth, 1.7);
  assert.equal(makeIcon({ paths: ["M1 1h4"], viewBox: "0 0 16 16" })({}).props.strokeWidth, 1.3);
  assert.equal(element.children.length, 3);
  assert.equal(makeIcon({ paths: ["M0 0h10"], viewBox: "0 0 10 10" })({}).props.viewBox, "0 0 10 10");
  assert.equal(makeIcon(({ active }) => active)({ active: true }), true);
  assert.throws(() => makeIcon("unknown"), /无效图标/);
});

test("公共默认规则为空；异常配置不污染注册函数", () => {
  assert.deepEqual(Object.keys(RULES), []);
  assert.ok(Object.values(RULES).every(rule => !Object.hasOwn(rule, "label") && !Object.hasOwn(rule, "icon")));
  const { slots } = ledger();
  const original = slots.register;
  assert.throws(() => install(slots, { "sample-code": { icon: "bad" } }), /无效图标/);
  assert.equal(slots.register, original);
});

function form(initial = { status: "loading" }) {
  let snapshot = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    update(value) { snapshot = value; for (const fn of listeners) fn(); }
  };
}

test("公开空规则默认不动 order、label、图标；自动排序需主动开启", () => {
  const { slots, entries } = ledger();
  section(slots, "sample-code", 5);
  const stop = installCore(slots);
  assert.equal(entries(SECTION)[0].options.order, 5);
  assert.equal(entries(ICON).length, 0);
  stop();
  installCore(slots, {}, { autoOrder: true, extraStart: 70 });
  assert.equal(entries(SECTION)[0].options.order, 70);
});

test("Host 表单加载后应用规则，改配置即时更新，删除覆盖恢复原始值", () => {
  const { bindConfig } = load();
  const { slots, entries } = ledger();
  section(slots, "sample-code", 15, "原名");
  const source = form();
  const stop = bindConfig(slots, source);
  assert.equal(entries(SECTION)[0].options.order, 15);
  source.update({ status: "ready", value: { rules: { "sample-code": { order: 31, label: "自定", icon: "code" } } } });
  assert.equal(entries(SECTION)[0].options.label, "自定");
  assert.equal(entries(ICON).length, 1);
  source.update({ status: "ready", value: { rules: { "sample-code": { label: "第二次" } } } });
  assert.equal(entries(SECTION)[0].options.order, 15);
  assert.equal(entries(SECTION)[0].options.label, "第二次");
  assert.equal(entries(ICON).length, 0);
  const version = slots.getVersion(SECTION);
  source.update({ status: "ready", value: { rules: { "sample-code": { label: "第二次" } } } });
  assert.equal(slots.getVersion(SECTION), version);
  source.update({ status: "ready", value: { rules: {} } });
  assert.equal(entries(SECTION)[0].options.label, "原名");
  stop();
});

test("Cordis 风格每次绑定新函数的 Service Proxy 能正确卸载并重装", () => {
  const { slots, entries } = ledger();
  const proxy = new Proxy(slots, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== "function") return value;
      return Object.assign(value.bind(target), value);
    }
  });
  const { bindConfig } = load();
  section(proxy, "sample-code", 15);
  const source = form({ status: "ready", value: { rules: { "sample-code": { label: "第一次", icon: "star" } } } });
  const stop = bindConfig(proxy, source);
  source.update({ status: "ready", value: { rules: { "sample-code": { label: "第二次", icon: "code" } } } });
  assert.equal(entries(SECTION)[0].options.label, "第二次");
  assert.equal(entries(ICON).length, 1);
  stop();
  assert.equal(entries(SECTION)[0].options.label, "sample-code");
  assert.equal(proxy.register.dshSettingsCustomizer, undefined);
});

test("Host 不再提供配置时撤销覆盖；卸载后不再跟随变化", () => {
  const { bindConfig } = load();
  const { slots, entries } = ledger();
  section(slots, "sample-code", 15);
  const source = form({ status: "ready", value: { rules: { "sample-code": { order: 31 } } } });
  const stop = bindConfig(slots, source);
  assert.equal(entries(SECTION)[0].options.order, 31);
  source.update({ status: "unavailable" });
  assert.equal(entries(SECTION)[0].options.order, 15);
  stop();
  source.update({ status: "ready", value: { rules: { "sample-code": { order: 50 } } } });
  assert.equal(entries(SECTION)[0].options.order, 15);
});

test("Cordis apply 从固定的个人 namespace 读配置并注册清理", () => {
  const { plugin } = load();
  const { slots, entries } = ledger();
  const source = form({ status: "ready", value: { rules: { "sample-code": { order: 31 } } } });
  let dispose;
  const requested = [];
  plugin.apply({ slots, configForms: { get(ns) { requested.push(ns); return ns === 'settings-customizer' ? source : form(); } },
    effect(setup) { dispose = setup(); } });
  assert.deepEqual(requested,['settings-customizer','interface-customizer','dsh-context']);
  section(slots, "sample-code", 15);
  assert.equal(entries("plugins.bundle.config")[0].options.key, "dsh-settings-customizer");
  assert.equal(entries(SECTION)[0].options.order, 31);
  dispose();
  assert.equal(entries(SECTION)[0].options.order, 15);
});

test("编辑器识别后来安装的菜单、其原始顺序和原图标", () => {
  const { install, menuRows, previewOps, ruleOp } = load();
  const { slots, entries } = ledger();
  const rules = { sample: { order: 4, icon: "star" }, later: { icon: "dsh:globe" } };
  section(slots, "sample", 80);
  install(slots, rules);
  const laterIcon = () => null;
  section(slots, "later", 15, () => "后来安装");
  slots.register({ name: ICON, id: "later", priority: -5 }, laterIcon);
  const rows = reset => menuRows(entries(SECTION), entries(ICON), { value: { rules } },
    previewOps(reset ? [ruleOp("sample", "order", null)] : []));
  assert.deepEqual(Array.from(rows(false), row => [row.id, row.order]), [["sample", 4], ["later", 15]]);
  assert.deepEqual(Array.from(rows(true), row => [row.id, row.order]), [["later", 15], ["sample", 80]]);
  assert.equal(rows(false)[1].originalIcon.component, laterIcon);
  assert.equal(rows(false)[1].icon, "dsh:globe");
});

test("改名只预览导航；清除覆盖恢复会随语言变化的原名", () => {
  const { install, menuRows, stageOps, ruleOp, planOps, previewOps } = load();
  const { slots, entries } = ledger();
  let label = "示例";
  section(slots, "sample", 5, () => label);
  const snapshot = config({ sample: { label: "自定义", order: 25, icon: "star" } });
  const stop = install(slots, snapshot.value.rules);
  const rows = edits => menuRows(entries(SECTION), entries(ICON), snapshot, previewOps(edits));
  assert.equal(rows([])[0].label, "自定义");
  assert.equal(rows([])[0].canRestoreLabel, true);
  const draft = stageOps(new Map(), snapshot, [ruleOp("sample", "label", "  新名字  ")]);
  const rename = planOps(draft, snapshot).safe;
  assert.equal(plain(rename[0]).value, "新名字");
  assert.equal(rows(rename)[0].label, "新名字");
  assert.equal(entries(SECTION)[0].options.label, "自定义");
  const restore = planOps(stageOps(draft, snapshot, [ruleOp("sample", "label", null)]), snapshot).safe;
  assert.deepEqual(plain(restore), [{ op: "unset", path: ["rules", "sample", "label"] }]);
  label = "Example";
  assert.equal(rows(restore)[0].label, "Example");
  assert.equal(rows(restore)[0].order, 25);
  assert.equal(rows(restore)[0].icon, "star");
  stop();
  assert.equal(entries(SECTION)[0].options.label(), "Example");
});

test("移动可穿过相同顺序及边界，只在同序时调整相邻项", () => {
  const { moveOrders } = load();
  const rows = ["a", "b", "c", "d"].map((id, i) => ({ id, order: [-1000000, -1000000, -1000000, 1000000][i] }));
  for (const [from, to, expected] of [[3, 1, "adbc"], [1, 0, "bacd"], [0, 3, "bcda"], [3, 3, "abcd"]]) {
    const edits = new Map(moveOrders(rows, from, to));
    assert.ok([...edits.values()].every(value => value >= -1000000 && value <= 1000000));
    assert.equal([...rows].sort((l, r) => (edits.get(l.id) ?? l.order) - (edits.get(r.id) ?? r.order))
      .map(row => row.id).join(""), expected);
  }
  const unique = rows.map((row, i) => ({ ...row, order: i * 5 }));
  assert.deepEqual(Array.from(moveOrders(unique, 3, 1), edit => [...edit]), [["d", 2.5]]);
});

function config(rules, revision = 1, extra = {}) {
  const value = { autoOrder: false, rules };
  return { status: "ready", writable: true, revision, value, user: value, ...extra };
}
const plain = value => JSON.parse(JSON.stringify(value));

test('侧栏即时识别已注册、重注册和后来注册的项；清除与卸载还原', () => {
  const {bindSurfaces,nativeSurfaceEntry} = load(), {slots,entries} = ledger();
  const slot='sidebar.panellist', add=id=>slots.register({name:slot,id,order:10},noop);
  const del = add('x');
  const source = form({status:'ready',value:{sidebar:{x:{order:-4,icon:'star'},y:{order:8}}}});
  const stop=bindSurfaces({slots},source);
  function entry(id){return entries(slot).find(e=>e.options.id===id);}
  assert.notEqual(entry('x').component,noop);assert.equal(entry('x').options.order,-4);
  assert.equal(nativeSurfaceEntry(entry('x')).component,noop);
  del();add('y');add('x');assert.equal(entry('y').options.order,8);assert.equal(entry('x').options.order,-4);
  source.update({status:'ready',value:{sidebar:{x:{order:-4,icon:'bot'},y:{order:8}}}});
  assert.equal(nativeSurfaceEntry(entry('x')).component,noop);
  source.update({status:'ready',value:{sidebar:{y:{icon:'bot'}}}});
  assert.equal(entry('x').component,noop);assert.equal(entry('x').options.order,10);assert.notEqual(entry('y').component,noop);
  assert.equal(nativeSurfaceEntry(entry('x')).component,noop);
  assert.equal(nativeSurfaceEntry(entry('y')).component,noop);
  stop();assert.equal(entry('y').component,noop);assert.equal(entries(slot).length,2);
});

test('任意侧栏入口都可从面板与更多隐藏，恢复和卸载不注销原插件', () => {
  const {bindSurfaces}=load(),{slots,entries}=ledger(),Native=()=>null;
  for(const id of ['plugins','sample-a','sample-b']) slots.register({name:'sidebar.panellist',id,order:0},noop);
  slots.register({name:'sidebar',children:{'sidebar.panellist.actions':{}}},Native);
  const source=form({status:'ready',value:{sidebar:{'sample-a':{enabled:false}}}});
  const stop=bindSurfaces({slots},source), panels=['plugins','sample-a','sample-b'].map(id=>({id}));
  const node=entries('sidebar')[0].component({usePanels:fn=>fn(panels),renderSlot:(_,share)=>share,renderFactorySlot:()=>null});
  assert.deepEqual(node.props.usePanels(x=>x).map(p=>p.id),['plugins','sample-b']);
  const more=node.props.renderSlot('sidebar.panellist.actions',{entries:panels});
  assert.deepEqual(more.entries.map(p=>p.id),['plugins','sample-b']);
  assert.equal(entries('sidebar.panellist').length,3);
  source.update({status:'ready',value:{sidebar:{'sample-a':{enabled:true}}}});
  assert.equal(entries('sidebar')[0].component,Native);
  stop();assert.equal(entries('sidebar')[0].component,Native);
});

test('会话标签：对话可排第二；激活、点击与更多菜单始终使用真实 ID', () => {
  const {bindSurfaces,headerTabs}=load(),{slots,entries}=ledger();
  const owner='conversation.session.header',menu=owner+'.views.actions', native=()=>null;
  const tabs=[{id:'chat',label:'Chat'},{id:'trajectory',label:'Trajectory'}];
  slots.register({name:owner,children:{[menu]:{}}},native);
  tabs.forEach((t,i)=>slots.register({name:'conversation.view',...t,order:i*10},noop));
  const source=form({status:'ready',value:{views:{trajectory:{order:-5,label:'日志'}}}});
  const stop=bindSurfaces({slots},source);
  const clicks=[],pins=[];const node=entries(owner)[0].component({useStore:fn=>fn({view:null}),useConversationViews:fn=>fn(tabs),selectView:id=>clicks.push(id),setPinned:(...args)=>pins.push(args),renderSlot:(_,share)=>share});
  const visible=node.props.useConversationViews(x=>x);assert.equal(visible[0].label,'日志');assert.equal(visible[1].id,node.props.useStore(s=>s.view));
  node.props.selectView(visible[1].id);node.props.selectView(visible[0].id);assert.deepEqual(clicks,['chat','trajectory']);
  const more=node.props.renderSlot(menu,{entries:[visible[1]]});more.onOpen(more.entries[0].id);more.onPinnedChange(more.entries[0].id,false);
  assert.equal(clicks.at(-1),'chat');assert.deepEqual(pins,[['chat',false]]);
  assert.equal(headerTabs(tabs,{trajectory:{label:'日志'}},[]).alias,undefined);
  stop();assert.equal(entries(owner)[0].component,native);assert.equal(tabs[1].label,'Trajectory');
});

test('任意会话标签可隐藏；保存的取消固定进入原生 More 折叠',()=>{
  const {bindSurfaces}=load(),{slots,entries}=ledger(),owner='conversation.session.header',menu=owner+'.views.actions',Native=()=>null;
  const tabs=['chat','trajectory','notes'].map((id,i)=>({id,label:id,order:i}));
  slots.register({name:owner,children:{[menu]:{}}},Native);
  tabs.forEach(t=>slots.register({name:'conversation.view',...t},noop));
  const source=form({status:'ready',value:{views:{notes:{enabled:false}}}});
  const stop=bindSurfaces({slots},source), pins=[];
  const props={useStore:fn=>fn({view:'chat'}),useConversationViews:fn=>fn(tabs),useEntryPins:fn=>fn([]),selectView:()=>{},setPinned:(...a)=>pins.push(a),renderSlot:(_,share)=>share};
  let node=entries(owner)[0].component(props);
  assert.deepEqual(node.props.useConversationViews(x=>x).map(t=>t.id),['chat','trajectory']);
  source.update({status:'ready',value:{views:{notes:{enabled:true,pinned:false},trajectory:{pinned:false}}}});
  node=entries(owner)[0].component(props);
  assert.deepEqual(plain(node.props.useEntryPins(x=>x)),['notes','trajectory']);
  const more=node.props.renderSlot(menu,{entries:[{id:'notes'}],onDismiss:()=>{}});more.onPinnedChange('notes',true);
  assert.deepEqual(pins,[['notes',true]]);stop();
});

test('入口开关使用插件原值；上下文标签开关不改变右侧栏', () => {
  const {gateState,gateValue}=load();for(const [a,b] of [['all','sidebar'],['tab','hide']]){
    assert.equal(gateValue({placement:true},a,false),b);assert.equal(gateValue({placement:true},b,true),a);
    assert.equal(gateState({placement:true},b),false);
  }
  assert.equal(gateValue({},'hide',true),'show');assert.equal(gateState({},'hide'),false);assert.equal(gateState({},'unknown'),undefined);
});

test('原生取消固定和重新固定写入 profile，冷启动恢复且不误写默认值', async () => {
  const {bridgePins}=load(), host=form(config({},1,{value:{sidebar:{first:{pinned:false,order:3}}}}));
  let writes=0;
  host.mutate=async(ops,rev)=>{const old=host.getSnapshot();assert.equal(old.revision,rev);const value=structuredClone(old.value);
    for(const {path:[,id],value:pin} of ops)(value.sidebar[id]??={}).pinned=pin;
    host.update({...old,value,user:value,revision:rev+1});writes++;return true;};
  const boot=()=>{const native=form([]);const set=(id,pinned)=>{const ids=native.getSnapshot();if(id==='plugins'||pinned!==ids.includes(id))return;
    native.update(pinned?ids.filter(x=>x!==id):[...ids,id]);};
    const stop=bridgePins(host,native,set,failed=>assert.equal(failed,false));return {native,set,stop};};
  let app=boot();assert.deepEqual(app.native.getSnapshot(),['first']);assert.equal(writes,0);
  app.set('second',false);await new Promise(resolve=>setImmediate(resolve));assert.equal(host.getSnapshot().value.sidebar.second.pinned,false);
  app.stop();app=boot();assert.deepEqual(app.native.getSnapshot(),['first','second']);assert.equal(writes,1);
  app.set('first',true);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(host.getSnapshot().value.sidebar.first,{order:3,pinned:true});
  app.stop();app=boot();assert.deepEqual(app.native.getSnapshot(),['second']);assert.equal(writes,2);app.stop();
});

test('会话标签固定写入 views，冷启动恢复并跳过系统对话项', async()=>{
  const {bridgePins}=load(), host=form(config({},1,{value:{views:{trajectory:{pinned:false}}}}));
  const ops=[];host.mutate=async(o)=>{ops.push(...o);return true;};
  const native=form([]),set=(id,pinned)=>{const ids=native.getSnapshot();if(pinned===!ids.includes(id))return;native.update(pinned?ids.filter(x=>x!==id):[...ids,id]);};
  const stop=bridgePins(host,native,set,()=>{},'views');
  assert.deepEqual(native.getSnapshot(),['trajectory']);
  set('chat',false);set('notes',false);await new Promise(r=>setImmediate(r));
  assert.deepEqual(ops.map(o=>o.path.join('.')),['views.notes.pinned']);stop();
});

test('编队由原插件单次写入：不碰上下文/洞察、不并写表单、不误报回执', async () => {
  const {setContextGate}=load(), prefs={fleetTab:'hide',defaultPlacement:'tab',insightsEntry:'show'};
  const host=form({status:'ready',writable:true,revision:0,value:prefs});
  const calls=[], gate={field:'fleetTab'}, entry={module:'dsh-context',options:{key:'dsh-context'},inject:()=>({hooks:{contextSettings:{}},set:(...args)=>calls.push(args)})};
  const slots={entriesOfSlot:()=>[entry]};
  const job=setContextGate(slots,host,gate,'hide',true,1000);
  host.update({...host.getSnapshot(),revision:1});
  host.update({...host.getSnapshot(),revision:2,value:{...prefs,fleetTab:'show'}});
  assert.equal(await job,true);assert.deepEqual(calls,[['fleetTab','show']]);
  assert.equal(await setContextGate(slots,host,gate,'hide',true),false);
  assert.equal(await setContextGate({entriesOfSlot:()=>[]},host,gate,'show',false),false);
  assert.equal(await setContextGate(slots,host,gate,'show',false,8),false);
  assert.deepEqual(host.getSnapshot().value,{...prefs,fleetTab:'show'});
});

test("恢复顺序只针对点击时的覆盖，包括未注册的菜单，不清名称或图标", () => {
  const { resetOrders, planOps, stageOps, ruleOp } = load();
  const snapshot = config({
    current: { order: 15, label: "当前", icon: "star" }, disabled: { order: 20, label: "已停用", icon: "bot" }
  });
  snapshot.value.autoOrder = true;
  const staged = stageOps(new Map(), snapshot, [ruleOp("current", "order", 19), ruleOp("current", "icon", null)]);
  const draft = resetOrders(staged, snapshot);
  const latest = config({ ...snapshot.value.rules, newcomer: { order: 80 } }, 2);
  latest.value.autoOrder = true;
  const result = planOps(draft, latest);
  assert.deepEqual(plain(result.conflicts), []);
  assert.deepEqual(plain(result.safe), [
    { op: "unset", path: ["rules", "current", "order"] },
    { op: "unset", path: ["rules", "current", "icon"] },
    { op: "set", path: ["autoOrder"], value: false },
    { op: "unset", path: ["rules", "disabled", "order"] }
  ]);
});

test("显式覆盖即使与继承值相同也可以清除；继承值变了须复核", () => {
  const { menuRows, stageOps, planOps, ruleOp, previewOps } = load();
  const { slots, entries } = ledger();
  section(slots, "sample", 5, "Host name");
  const snapshot = config({ sample: { label: "Inherited" } }, 1, { base: { rules: { sample: { label: "Inherited" } } } });
  assert.ok(menuRows(entries(SECTION), [], snapshot)[0].canRestoreLabel);
  const draft = stageOps(new Map(), snapshot, [ruleOp("sample", "label", null)]);
  assert.equal(planOps(draft, snapshot).safe.length, 1);
  const latest = { ...snapshot, revision: 2, base: { rules: { sample: { label: "New base" } } } };
  const { safe, conflicts } = planOps(draft, latest);
  assert.equal(safe.length, 0);
  assert.equal(conflicts[0].desired, "New base");
  assert.equal(menuRows(entries(SECTION), [], latest, previewOps([conflicts[0].op]))[0].label, "New base");
});

test("字段第一次编辑时独立取基准；空名不写入", async () => {
  const { stageOps, planOps, ruleOp, commitDraft } = load();
  const first = config({ sample: { label: "初版", icon: "star" } });
  const second = config({ sample: { label: "初版", icon: "bot" } }, 2);
  let draft = stageOps(new Map(), first, [ruleOp("sample", "label", "新版")]);
  draft = stageOps(draft, second, [ruleOp("sample", "icon", "code")]);
  assert.equal(planOps(draft, second).safe.length, 2);
  assert.equal(planOps(draft, second).conflicts.length, 0);
  draft = stageOps(draft, second, [ruleOp("sample", "label", "　 ")]);
  assert.equal(await commitDraft({ getSnapshot() { assert.fail("blank names must not be written"); } }, draft), "refused");
});

test("并发写不同字段只按新修订重试一次；同值已保存则不再写", async () => {
  const { stageOps, ruleOp, commitDraft } = load();
  let snapshot = config({ sample: { label: "初版", icon: "star" } });
  const next = config({ sample: { label: "初版", icon: "bot" } }, 2);
  const draft = stageOps(new Map(), snapshot, [ruleOp("sample", "label", "新版")]);
  const revisions = [];
  const form = {
    getSnapshot: () => snapshot,
    async mutate(ops, revision) {
      assert.deepEqual(plain(ops), [{ op: "set", path: ["rules", "sample", "label"], value: "新版" }]);
      revisions.push(revision);
      if (revision === 1) { snapshot = next; return false; }
      return true;
    }
  };
  assert.equal(await commitDraft(form, draft), "saved");
  assert.deepEqual(revisions, [1, 2]);
  snapshot = config({ sample: { label: "新版", icon: "bot" } }, 3);
  assert.equal(await commitDraft(form, draft), "upToDate");
  assert.deepEqual(revisions, [1, 2]);
});

test("拒绝写入后出现同字段冲突，不自动覆盖；保留当前值仅提交其他字段", async () => {
  const { stageOps, ruleOp, planOps, commitDraft } = load();
  let snapshot = config({ sample: { label: "之前", icon: "star" } });
  const draft = stageOps(new Map(), snapshot, [ruleOp("sample", "label", "我的"), ruleOp("sample", "icon", "code")]);
  const calls = [];
  const form = {
    getSnapshot: () => snapshot,
    async mutate(ops, revision) {
      calls.push({ ops: plain(ops), revision });
      if (revision === 1) { snapshot = config({ sample: { label: "另一端", icon: "star" } }, 2); return false; }
      return true;
    }
  };
  assert.equal(await commitDraft(form, draft), "review");
  assert.equal(await commitDraft(form, draft), "review");
  const { conflicts } = planOps(draft, snapshot);
  assert.equal(conflicts[0].latest.value, "另一端");
  assert.equal(conflicts[0].desired, "我的");
  assert.equal(calls.length, 1);
  assert.equal(await commitDraft(form, draft, { snapshot, overwrite: false }), "kept");
  assert.deepEqual(calls[1], { revision: 2, ops: [{ op: "set", path: ["rules", "sample", "icon"], value: "code" }] });
});

test("覆盖只适用于用户看到的修订，既不提交过期确认也不重试已拒绝的覆盖", async () => {
  const { stageOps, ruleOp, commitDraft } = load();
  const before = config({ sample: { label: "before" } });
  const shown = config({ sample: { label: "theirs" } }, 2);
  let snapshot = config({ sample: { label: "newer" } }, 3);
  const draft = stageOps(new Map(), before, [ruleOp("sample", "label", "mine")]);
  const calls = [];
  const form = {
    getSnapshot: () => snapshot,
    async mutate(ops, revision) {
      calls.push({ ops: plain(ops), revision });
      if (revision === 3) { snapshot = config({ sample: { label: "newest" } }, 4); return false; }
      return true;
    }
  };
  assert.equal(await commitDraft(form, draft, { snapshot: shown, overwrite: true }), "reviewAgain");
  assert.deepEqual(calls, []);
  assert.equal(await commitDraft(form, draft, { snapshot, overwrite: true }), "reviewAgain");
  assert.equal(calls.length, 1);
  assert.equal(await commitDraft(form, draft, { snapshot, overwrite: true }), "saved");
  assert.deepEqual(calls[1], { revision: 4, ops: [{ op: "set", path: ["rules", "sample", "label"], value: "mine" }] });
});

test("宿主拒绝且修订未变时不重试，不用退化为无修订写入", async () => {
  const { stageOps, ruleOp, commitDraft } = load();
  const snapshot = config({ sample: { label: "old" } }, 0);
  const draft = stageOps(new Map(), snapshot, [ruleOp("sample", "label", "new")]);
  const calls = [];
  const mutate = async (ops, revision) => { calls.push(revision); return false; };
  assert.equal(await commitDraft({ getSnapshot: () => snapshot, mutate }, draft), "refused");
  assert.equal(await commitDraft({ getSnapshot: () => ({ ...snapshot, revision: undefined }), mutate }, draft), "refused");
  assert.deepEqual(calls, [0]);
});

test("自定义图标请求以菜单 ID 定位图标字段", () => {
  const { iconPrompt } = load();
  for (const zh of [true, false]) {
    const prompt = iconPrompt({ id: "demo-menu", label: "Demo menu" }, zh);
    assert.ok(prompt.includes('"label":"Demo menu"'));
    assert.ok(prompt.includes('["rules","demo-menu","icon"]'));
    assert.ok(prompt.includes("cordis.patch.yml"));
    assert.ok(prompt.includes('"viewBox":"0 0 16 16"'));
  }
});

test('侧栏自定义图标请求精确指向新配置行，并保护旧规则和入口偏好',()=>{
  const {surfaceIconPrompt}=load();
  for(const zh of [true,false]){
    const prompt=surfaceIconPrompt({id:'plugin:demo',label:'示例入口'},zh);
    assert.ok(prompt.includes('"id":"plugin:demo"'));
    assert.ok(prompt.includes('["sidebar","plugin:demo","icon"]'));
    for(const text of ['interface-customizer','dsh-settings-customizer/interface','settings-customizer','order','pinned','enabled','cordis.patch.yml']) assert.ok(prompt.includes(text),text);
    assert.ok(prompt.includes('"viewBox":"0 0 16 16"'));
  }
});
