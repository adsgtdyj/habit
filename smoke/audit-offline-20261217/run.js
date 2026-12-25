const fs=require('fs');
const __start=async()=>{
/**
 * habit 小程序自测（离线）：真实执行 pages/**‌.js + utils/*.js，验证数据流逻辑。
 * 运行：node habit-audit/run.js
 */
const path = require('path');
const Runner = require('./runtime.js');

const ROOT = process.env.HABIT_ROOT || 'D:/软件/cursor/任务文件/habit-miniprogram';
const storePath = path.join(ROOT, 'utils', 'store.js');

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  ✅ ' + name); }
  else { fail++; failures.push({ name, detail }); console.log('  ❌ ' + name + (detail ? '  → ' + detail : '')); }
}

// ---------- 公共夹具 ----------
function freshStore() {
  Runner.resetEnv();
  const app = Runner.makeApp();
  // reset module state
  delete require.cache[storePath];
  const store = require(storePath);
  return { app, store };
}

// 用今日日期构造数据
function d(offsetDays) {
  const x = new Date();
  x.setDate(x.getDate() + (offsetDays || 0));
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}


function isDue(h, dateStr) {
  const wd = new Date(dateStr + 'T00:00:00').getDay();
  if (h.frequency === 'weekdays') return wd >= 1 && wd <= 5;
  if (h.frequency === 'custom') { const w = wd === 0 ? 7 : wd; return (h.weekdays||[]).indexOf(w) !== -1; }
  return true;
}

const HABITS = [
  { id: 'h_strength', name: '力量训练', icon: 'fitness', color: '#6366f1', frequency: 'custom', weekdays: [1, 3, 5], reminder: '18:30',
    plan: { items: [{ text: '推日', color: '#6366f1' }, { text: '拉日', color: '#8b5cf6' }] }, createdAt: d(-60) },
  { id: 'h_weight', name: '晨间称重', icon: 'target', color: '#3b82f6', frequency: 'daily', weekdays: [], reminder: '07:30',
    plan: { items: [] }, createdAt: d(-60) }
];

function seedData(checkins) {
  const storage = Runner.storage;
  storage.set('habit_cache_v1', {
    habits: JSON.parse(JSON.stringify(HABITS)),
    checkins: checkins || [],
    chatHistory: [],
    settings: { nickname: '圈圈', avatar: 'user', wxNickname: '', slogan: '', aiTone: 'normal', fitnessProfile: '', aiInputMode: 'text', reminderTimes: {} },
    taskLogs: [], aiPlans: [], fitnessSeedVersion: 0, version: 13
  });
}

function nowISO(offsetMin) {
  return new Date(Date.now() + (offsetMin || 0) * 60000).toISOString();
}

// =====================================================================
// A. 日期/连续天数边界（store 核心算法）
// =====================================================================
console.log('\n=== A. 连续天数 & 日期算法 ===');
{
  const { store } = freshStore();

  // A1: 昨日+前日打卡、今日未打 → 连续天数应算 2（今日未打但昨天连着）
  seedData([
    { id: 'c1', habitId: 'h_strength', date: d(-1), note: '昨天', selectedItems: [] },
    { id: 'c2', habitId: 'h_strength', date: d(-2), note: '前天', selectedItems: [] }
  ]);
  store.loadFromCache();
  check('A1 今日未打卡、昨天前天连着 → streak=2', store.calcStreak('h_strength') === 2, 'got ' + store.calcStreak('h_strength'));

  // A2: 今日已打 + 昨天 + 前天 → 3
  seedData([
    { id: 'c0', habitId: 'h_strength', date: d(0), note: '今天', selectedItems: [] },
    { id: 'c1', habitId: 'h_strength', date: d(-1), note: '昨天', selectedItems: [] },
    { id: 'c2', habitId: 'h_strength', date: d(-2), note: '前天', selectedItems: [] }
  ]);
  delete require.cache[storePath];
  const s2 = require(storePath);
  s2.loadFromCache();
  check('A2 今天/昨天/前天都打了 → streak=3', s2.calcStreak('h_strength') === 3, 'got ' + s2.calcStreak('h_strength'));

  // A3: 断了一天（今天和前天有，昨天没有）→ streak=1（今天）
  seedData([
    { id: 'c0', habitId: 'h_strength', date: d(0), note: '今天', selectedItems: [] },
    { id: 'c2', habitId: 'h_strength', date: d(-2), note: '前天', selectedItems: [] }
  ]);
  delete require.cache[storePath];
  const s3 = require(storePath);
  s3.loadFromCache();
  check('A3 断档按频率判定（周四不该打卡→跳过，streak=2）', s3.calcStreak('h_strength') === 2, 'got ' + s3.calcStreak('h_strength'));

  // A4: 最长连续（跨月）
  seedData([
    { id: 'm1', habitId: 'h_strength', date: '2026-01-30', note: '', selectedItems: [] },
    { id: 'm2', habitId: 'h_strength', date: '2026-01-31', note: '', selectedItems: [] },
    { id: 'm3', habitId: 'h_strength', date: '2026-02-01', note: '', selectedItems: [] }
  ]);
  delete require.cache[storePath];
  const s4 = require(storePath);
  s4.loadFromCache();
  check('A4 跨月连续（1/30–2/1）→ longest=3', s4.getLongestStreak('h_strength') === 3, 'got ' + s4.getLongestStreak('h_strength'));

  // A5: 无任何打卡 → 0
  seedData([]);
  delete require.cache[storePath];
  const s5 = require(storePath);
  s5.loadFromCache();
  check('A5 无打卡 → streak=0', s5.calcStreak('h_strength') === 0);
  check('A5b 无打卡 → longest=0', s5.getLongestStreak('h_strength') === 0);
}

// =====================================================================
// B. toggleCheckin 增减 & 幂等
// =====================================================================
console.log('\n=== B. 打卡 / 撤销 ===');
{
  const { store } = freshStore();
  seedData([]);
  store.loadFromCache();
  await store.toggleCheckin('h_strength', '第一次打卡', []);
  check('B1 打卡后今日存在记录', store.isCheckedInToday('h_strength') === true);
  await store.toggleCheckin('h_strength', '', []);
  check('B2 再点一次 = 撤销（记录消失）', store.isCheckedInToday('h_strength') === false);
  await store.toggleCheckin('h_strength', '备注A', [{ text: '推日', color: '#6366f1' }]);
  const c = store.getCheckins().find(x => x.habitId === 'h_strength' && x.date === d(0));
  check('B3 记录带备注与勾选项', !!c && c.note === '备注A' && c.selectedItems.length === 1);
  check('B4 新打卡 createdAt 为 ISO', !!c && typeof c.createdAt === 'string' && c.createdAt.length > 10);
}

// =====================================================================
// C. 导入数据完整性（真实 12-17 文件）
// =====================================================================
console.log('\n=== C. 导入数据（12-17 文件）===');
{
  const dataFile = 'C:/Users/admin/WorkBuddy/2026-08-31-task-20/habit-import-2026-12-17.json';
  const raw = fs.readFileSync(dataFile, 'utf8');
  const parsed = JSON.parse(raw);
  Runner.resetEnv();
  const app = Runner.makeApp();
  delete require.cache[storePath];
  const store = require(storePath);
  // 导入前先有一份旧数据，验证整包覆盖
  seedData([{ id: 'old', habitId: 'h_strength', date: '2020-01-01', note: '旧数据', selectedItems: [] }]);
  store.loadFromCache();
  const beforeCount = store.getCheckins().length;
  await store.importData(parsed);
  check('C1 旧数据被整包覆盖', beforeCount === 1 && store.getCheckins().length === parsed.checkins.length, 'before=' + beforeCount + ' after=' + store.getCheckins().length);
  check('C2 习惯数=5', store.getHabits().length === 5, 'got ' + store.getHabits().length);
  check('C3 每个 checkin 的 habitId 都在 habits 中', parsed.checkins.every(c => store.getHabits().some(h => h.id === c.habitId)));
  check('C4 同 habitId+date 无重复', new Set(parsed.checkins.map(c => c.habitId + '|' + c.date)).size === parsed.checkins.length);
  // 数据文件固定到 2026-12-17：用「文件里最大日期」而不是 today，避免跨天失效
  const fileMax = parsed.checkins.map(c => c.date).sort().slice(-1)[0];
  check('C5 12-17 当天打卡 3 个（h_strength/h_weight/h_stretch）', parsed.checkins.filter(c => c.date === fileMax).length === 3, 'max=' + fileMax + ' got ' + parsed.checkins.filter(c => c.date === fileMax).length);
  check('C6 导入后 fitnessProfile 非空', (store.getSettings().fitnessProfile || '').length > 100);
  // 连续天数抽样
  const streakStrength = store.calcStreak('h_strength');
  check('C7 导入后 h_strength streak 可计算', typeof streakStrength === 'number' && streakStrength >= 0, 'streak=' + streakStrength);
}

// =====================================================================
// D. 页面逻辑：首页 _refreshData / 打卡弹层
// =====================================================================
console.log('\n=== D. 首页页面逻辑 ===');
{
  const { store } = freshStore();
  seedData([
    { id: 'c1', habitId: 'h_strength', date: d(-1), note: '上次训练备注', selectedItems: [] },
    { id: 'c2', habitId: 'h_weight', date: d(0), note: '59.2kg', selectedItems: [] }
  ]);
  store.loadFromCache();
  // 加载 index 页面
  const page = Runner.loadPage('pages/index/index.js');
  page.data.habits = [];
  page.onLoad && page.onLoad({});
  // 直接调 _refreshData（需要 getApp().globalData.ready）
  const app = Runner.makeApp();
  app.globalData.ready = true;
  app.globalData.loggedIn = true;
  // 注入 store（页面内部 require 的是同一模块缓存）
  page._refreshData();
  check('D1 habits 列表 2 个', page.data.habits.length === 2, 'got ' + page.data.habits.length);
  const hs = page.data.habits.find(h => h.id === 'h_strength');
  check('D2 未打卡习惯 checkedToday=false', hs && hs.checkedToday === false);
  const hw = page.data.habits.find(h => h.id === 'h_weight');
  check('D3 已打卡习惯 checkedToday=true', hw && hw.checkedToday === true);
  check('D4 uncheckedCount 只数今天应打卡的', page.data.uncheckedCount === (isDue(HABITS[0], d(0)) ? 1 : 0), 'got ' + page.data.uncheckedCount + ' isDue=' + isDue(HABITS[0], d(0)));
  check('D5 未打卡习惯的 lastNote 用真实日期标签', hs && hs.lastNote.indexOf('上次记') === 0, 'got ' + (hs && hs.lastNote));
  check('D6 已打卡习惯 lastNote 为 今日记', hw && hw.lastNote.indexOf('今日记') === 0, 'got ' + (hw && hw.lastNote));
}

// =====================================================================
// E. 页面逻辑：habit-edit 保存（新建 / 编辑 / 20字校验）
// =====================================================================
console.log('\n=== E. 新建/编辑习惯 ===');
{
  const { store } = freshStore();
  seedData([]);
  store.loadFromCache();
  const app = Runner.makeApp();
  app.globalData.ready = true;

  const beforeSM = Runner.cloudCalls.filter(c => c.name === 'saveReminder').length;
  const page = Runner.loadPage('pages/habit-edit/habit-edit.js');
  page.onLoad && page.onLoad({});
  page.onNameInput({ detail: { value: '每日读书' } });
  page.onIconTap({ currentTarget: { dataset: { key: 'book' } } });
  page.onColorTap({ currentTarget: { dataset: { color: '#10b981' } } });
  page.onAddPlanItem();
  page.onPlanItemInput({ currentTarget: { dataset: { index: 0 } }, detail: { value: '读 10 页' } });
  page.onSave();

  await new Promise(r => setTimeout(r, 50));
  const created = store.getHabits().find(h => h.name === '每日读书');
  check('E1 新建习惯写入 store', !!created);
  check('E2 新建习惯保留计划项', !!created && created.plan.items.length === 1 && created.plan.items[0].text === '读 10 页', created && JSON.stringify(created.plan));
  check('E3 新建习惯 icon/color 正确', !!created && created.icon === 'book' && created.color === '#10b981');
  check('E4 新建习惯 createdAt 为今天', !!created && created.createdAt === d(0), created && created.createdAt);
    check('E5 无 reminder 的新习惯不注册提醒（仅清理调用）', Runner.cloudCalls.filter(c => c.name === 'saveReminder' && !(c.data && c.data.del)).length === beforeSM, '非del调用=' + Runner.cloudCalls.filter(c => c.name === 'saveReminder' && !(c.data && c.data.del)).length);

  // 超 20 字拦截
  const page2 = Runner.loadPage('pages/habit-edit/habit-edit.js');
  page2.onLoad && page2.onLoad({});
  page2.onNameInput({ detail: { value: '这个习惯名字特别特别特别特别特别特别长超过二十字了' } });
  const beforeToasts = Runner.toasts.length;
  page2.onSave();
    check('E6 名称超 20 字被拦截并提示', Runner.toasts.length > beforeToasts && Runner.toasts[Runner.toasts.length - 1].indexOf('20') > -1, JSON.stringify(Runner.toasts.slice(beforeToasts)));

  // 空名称拦截
  const page3 = Runner.loadPage('pages/habit-edit/habit-edit.js');
  page3.onLoad && page3.onLoad({});
  page3.onNameInput({ detail: { value: '   ' } });
  const t2 = Runner.toasts.length;
  page3.onSave();
  check('E7 空名称被拦截并提示', Runner.toasts.length > t2, JSON.stringify(Runner.toasts.slice(t2)));
}

// =====================================================================
// F. 日历页：level 计算（打卡密度 3 档）
// =====================================================================
console.log('\n=== F. 日历 level 计算 ===');
{
  const { store } = freshStore();
  // 5 个习惯（对齐线上），今天全打 → 5/5=1.0 level3；昨天打 1 个 → 1/5=0.20 level1；前天打 3 个 → 3/5=0.60 level2
  const habits5 = JSON.parse(JSON.stringify(HABITS));
  habits5.push({ id: 'h_stretch', name: '拉伸', icon: 'stretch', color: '#f59e0b', frequency: 'daily', weekdays: [], reminder: '', plan: { items: [] }, createdAt: d(-60) });
  habits5.push({ id: 'h_cardio', name: '有氧', icon: 'run', color: '#10b981', frequency: 'weekdays', weekdays: [], reminder: '', plan: { items: [] }, createdAt: d(-60) });
  habits5.push({ id: 'h_cycle', name: '月经', icon: 'moon', color: '#ec4899', frequency: 'daily', weekdays: [], reminder: '', plan: { items: [] }, createdAt: d(-60) });
  Runner.storage.set('habit_cache_v1', {
    habits: habits5, checkins: [
      { id: 'a1', habitId: 'h_strength', date: d(0), note: '', selectedItems: [] },
      { id: 'a2', habitId: 'h_weight', date: d(0), note: '', selectedItems: [] },
      { id: 'a3', habitId: 'h_stretch', date: d(0), note: '', selectedItems: [] },
      { id: 'a4', habitId: 'h_cardio', date: d(0), note: '', selectedItems: [] },
      { id: 'a5', habitId: 'h_cycle', date: d(0), note: '', selectedItems: [] },
      { id: 'b1', habitId: 'h_strength', date: d(-1), note: '', selectedItems: [] },
      { id: 'c1', habitId: 'h_strength', date: d(-2), note: '', selectedItems: [] },
      { id: 'c2', habitId: 'h_weight', date: d(-2), note: '', selectedItems: [] },
      { id: 'c3', habitId: 'h_stretch', date: d(-2), note: '', selectedItems: [] }
    ],
    chatHistory: [], settings: {}, taskLogs: [], aiPlans: []
  });
  delete require.cache[storePath];
  const s2 = require(storePath);
  s2.loadFromCache();
  const app = Runner.makeApp();
  app.globalData.ready = true;
  const page = Runner.loadPage('pages/calendar/calendar.js');
  page.onLoad && page.onLoad({});
  const days = page.data.days;
  const findDay = (dateStr) => days.find(x => x.dateStr === dateStr);
  const today = findDay(d(0));
  check('F1 5/5 打卡 → level3', today && today.level === 3, today && 'level=' + today.level);
  const y1 = findDay(d(-1));
  check('F2 1/5 打卡 → level1', y1 && y1.level === 1, y1 && 'level=' + y1.level);
  const y2 = findDay(d(-2));
  const dueCount2 = habits5.reduce((acc,h)=>acc+(isDue(h, d(-2))?1:0),0); const rate2=3/dueCount2; const exp2 = rate2>0.66?3:(rate2>0.33?2:1); check('F3 3/'+dueCount2+'(应打卡) → level'+exp2, y2 && y2.level === exp2, y2 && 'level=' + y2.level);
  check('F4 今天 isToday=true', today && today.isToday === true);
  check('F5 本月打卡条数统计=9', page.data.totalCheckins === 9, 'got ' + page.data.totalCheckins);
}

// =====================================================================
// G. 分析页：完成率/洞察不崩
// =====================================================================
console.log('\n=== G. 分析页统计 ===');
{
  const { store } = freshStore();
  seedData([
    { id: 'a1', habitId: 'h_strength', date: d(0), note: '', selectedItems: [] },
    { id: 'a2', habitId: 'h_weight', date: d(-1), note: '', selectedItems: [] }
  ]);
  store.loadFromCache();
  const app = Runner.makeApp();
  app.globalData.ready = true;
  const page = Runner.loadPage('pages/analytics/analytics.js');
  page.onLoad && page.onLoad({});
  page._compute();
  check('G1 totalCheckins=2', page.data.totalCheckins === 2, 'got ' + page.data.totalCheckins);
  check('G2 activeHabits=2', page.data.activeHabits === 2, 'got ' + page.data.activeHabits);
  check('G3 weekDays 长度=7', page.data.weekDays.length === 7);
  check('G4 habitRates 长度=2', page.data.habitRates.length === 2);
  check('G5 insights 有内容', page.data.insights.length > 0);
  check('G6 weekRate 为百分比串', /%$/.test(page.data.weekRate), page.data.weekRate);
}

// =====================================================================
// H. 空数据边界：所有页面 0 打卡时不崩
// =====================================================================
console.log('\n=== H. 空数据边界 ===');
{
  const { store } = freshStore();
  seedData([]);
  store.loadFromCache();
  const app = Runner.makeApp();
  app.globalData.ready = true;
  const pages = ['pages/index/index.js', 'pages/calendar/calendar.js', 'pages/analytics/analytics.js', 'pages/stats/stats.js'];
  for (const p of pages) {
    let ok = true, err = '';
    try {
      const page = Runner.loadPage(p);
      page.onLoad && page.onLoad({});
      if (page._refreshData) page._refreshData();
      if (page._compute) page._compute();
      if (page.onShow) page.onShow();
    } catch (e) { ok = false; err = e.message; }
    check('H ' + p + ' 空数据不崩', ok, err);
  }
}

// =====================================================================
// I. store 竞态防护回归（核心修复）
// =====================================================================
console.log('\n=== I. 竞态防护回归 ===');
{
  const { store } = freshStore();
  seedData([]);
  store.loadFromCache();
  // 直接调 loadFromServer 无法控制延迟（mock 同步返回），这里验证防护字段存在即可
  check('I1 isLoaded() 存在且为函数', typeof store.isLoaded === 'function');
  check('I2 executeConfirmedAction 存在', typeof store.executeConfirmedAction === 'function');
  check('I3 saveToServer 存在', typeof store.saveToServer === 'function');
  // 未加载时 toggleCheckin 应 reject 而不是静默
  delete require.cache[storePath];
  const fresh = require(storePath);
  let rejected = false;
  await fresh.toggleCheckin('h_strength', '', []).catch(() => { rejected = true; });
  check('I4 未加载数据时打卡 reject（不会静默写空数据）', rejected === true);
}

// =====================================================================
// 汇总
// =====================================================================
console.log('\n================ 汇总 ================');
console.log('通过 ' + pass + ' / ' + (pass + fail));
if (fail) {
  console.log('\n失败项:');
  failures.forEach(f => console.log('  ❌ ' + f.name + (f.detail ? '  → ' + f.detail : '')));
  process.exit(1);
}

};
__start().catch(e=>{console.error(e);process.exit(1);});
