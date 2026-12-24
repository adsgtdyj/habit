const api = require('./api.js');

// ----- In-memory state -----
let data = null;       // null until loaded from server
const CACHE_KEY = 'habit_cache_v1';

// ----- 读写竞态防护 -----
// 冷启动时 loadFromServer 的 GET 在飞行中，用户若此刻打卡（本地写 + PUT），
// GET 响应（不含新写的旧快照）回来会整体覆盖 data，把刚写的打卡无声抹掉——
// 表现即"从服务通知/提醒弹窗进入后打卡无响应"。
// 防护：记录最近一次本地写时间戳与在途保存数；GET 响应应用前检查，
// 若 GET 发出后发生过本地写（或写仍在途），丢弃该响应（本地即最新全量，
// 后续 PUT 会把状态收敛到云端），绝不回滚用户刚做的操作。
let lastLocalWriteAt = 0;
let saveInFlight = 0;
function markLocalWrite() { lastLocalWriteAt = Date.now(); }

// 数据刷新订阅：服务端数据回来后通知页面重渲染
let refreshedCallbacks = [];
function onRefreshed(cb) {
  refreshedCallbacks.push(cb);
  return function unsubscribe() {
    refreshedCallbacks = refreshedCallbacks.filter(c => c !== cb);
  };
}
function _fireRefreshed() {
  refreshedCallbacks.forEach(cb => { try { cb(); } catch (e) { console.warn(e); } });
}

function getDefaultData() {
  return {
    habits: [],
    checkins: [],
    chatHistory: [],
    settings: {
      nickname: '',
      avatar: 'user',
      wxNickname: '',
      slogan: '',
      aiTone: 'normal',
      fitnessProfile: '',
      aiInputMode: 'text',
      reminderTimes: {}
    },
    taskLogs: [],
    aiPlans: [],
    fitnessSeedVersion: 0,
    version: 13
  };
}

function getData() { return data || getDefaultData(); }
// 数据是否已从缓存/云端载入（用于打卡前的就绪检查，避免在默认空数据上静默操作）
function isLoaded() { return !!data; }
function getHabits() { return getData().habits; }
function getCheckins() { return getData().checkins; }
function getSettings() { return getData().settings; }
function getChatHistory() { return getData().chatHistory; }

// ----- Helpers -----
function uid() {
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
}

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function prevDay(dateStr) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

// ----- Persistence -----
// 微信 wx.cloud.callFunction 的 event 参数上限 1MB。data 里 chatHistory
// / taskLogs / aiPlans 会随时间无限增长，直接整包上传迟早撑爆。
// 上传前统一裁一次，保留最近的部分即可满足业务需求。
const UPLOAD_LIMITS = {
  chatHistory: 60,       // AI 上下文 + 用户翻看历史，60 条够 2 个月
  chatContentMax: 3000,  // 单条对话正文最长 3000 字符
  taskLogs: 150,
  aiPlans: 30,
  aiPlanContentMax: 6000 // 单个 aiPlan 序列化后最长 6KB
};

function trimStr(s, max) {
  if (typeof s !== 'string') return s;
  return s.length > max ? s.slice(0, max) + '…(截断)' : s;
}

const SETTINGS_LIMITS = {
  fitnessProfile: 20000,
  slogan: 1000,
  nickname: 100,
  wxNickname: 100,
  aiTone: 20,
  avatar: 100,
  aiInputMode: 20
  // reminderTimes 是对象，正常不会大；其他未知字符串字段兜底 5000
};

function trimSettings(settings) {
  if (!settings || typeof settings !== 'object') return settings;
  const out = Object.assign({}, settings);
  Object.keys(out).forEach(k => {
    if (typeof out[k] === 'string') {
      const max = SETTINGS_LIMITS[k] || 5000;
      out[k] = trimStr(out[k], max);
    }
  });
  return out;
}

function trimForUpload(src) {
  if (!src) return src;
  const out = Object.assign({}, src);

  if (out.settings) {
    out.settings = trimSettings(out.settings);
  }

  if (Array.isArray(out.chatHistory)) {
    const kept = out.chatHistory.slice(-UPLOAD_LIMITS.chatHistory);
    out.chatHistory = kept.map(m => ({
      role: m.role === 'ai' ? 'assistant' : m.role,
      content: trimStr(m.content != null ? m.content : m.text, UPLOAD_LIMITS.chatContentMax),
      time: m.time
    }));
  }

  if (Array.isArray(out.taskLogs) && out.taskLogs.length > UPLOAD_LIMITS.taskLogs) {
    out.taskLogs = out.taskLogs.slice(-UPLOAD_LIMITS.taskLogs);
  }

  if (Array.isArray(out.aiPlans)) {
    const kept = out.aiPlans.slice(-UPLOAD_LIMITS.aiPlans);
    out.aiPlans = kept.map(p => {
      const s = JSON.stringify(p);
      if (s.length <= UPLOAD_LIMITS.aiPlanContentMax) return p;
      // 单个 plan 太大：只保留 id/createdAt/name/短文本
      return {
        id: p.id,
        createdAt: p.createdAt,
        name: p.name || '',
        summary: trimStr(typeof p.content === 'string' ? p.content : s, UPLOAD_LIMITS.aiPlanContentMax),
        _truncated: true
      };
    });
  }

  return out;
}

function estimateSize(obj) {
  try { return JSON.stringify(obj).length; } catch (e) { return -1; }
}

function saveToServer() {
  if (!data) return Promise.resolve();
  const payload = trimForUpload(data);
  // 本地内存也同步裁一次，避免每次都推被截掉的那部分
  if (payload.chatHistory !== data.chatHistory) data.chatHistory = payload.chatHistory;
  if (payload.taskLogs !== data.taskLogs) data.taskLogs = payload.taskLogs;
  if (payload.aiPlans !== data.aiPlans) data.aiPlans = payload.aiPlans;

  // chatHistory 已拆到独立集合，普通保存不再上传，避免打卡/改设置重传聊天记录
  const { chatHistory, ...uploadPayload } = payload;

  const size = estimateSize(uploadPayload);
  const settingsFieldSizes = uploadPayload.settings ? Object.keys(uploadPayload.settings).reduce((acc, k) => {
    acc[k] = estimateSize(uploadPayload.settings[k]);
    return acc;
  }, {}) : {};
  const fieldSizes = {
    habits: estimateSize(uploadPayload.habits),
    checkins: estimateSize(uploadPayload.checkins),
    settings: estimateSize(uploadPayload.settings),
    settingsFields: settingsFieldSizes,
    taskLogs: estimateSize(uploadPayload.taskLogs),
    aiPlans: estimateSize(uploadPayload.aiPlans)
  };
  console.warn('[saveToServer] payload size', size, 'fields', fieldSizes);

  // 竞态防护：标记本地写时刻 + 在途保存计数，供 loadFromServer 检查
  markLocalWrite();
  saveInFlight++;
  return api.putData(uploadPayload).finally(() => { saveInFlight--; });
}

// 单独持久化聊天记录到独立集合 chat_history
function saveChat() {
  if (!data) return Promise.resolve();
  const messages = Array.isArray(data.chatHistory) ? data.chatHistory : [];
  return api.saveChat(messages);
}

// 本地缓存：冷启动先秒开缓存，再后台静默刷新
function loadFromCache() {
  try {
    const cached = wx.getStorageSync(CACHE_KEY);
    if (!cached) return false;
    data = mergeSeed(cached);
    return true;
  } catch (e) {
    console.warn('[loadFromCache] fail', e);
    return false;
  }
}

function _saveToCache() {
  try {
    wx.setStorage({ key: CACHE_KEY, data: data, fail: (e) => console.warn('[saveCache] fail', e) });
  } catch (e) {}
}

function loadFromServer() {
  const getDispatchedAt = Date.now();
  // getChat 失败（如尚未部署）不应阻断启动，降级为空聊天
  const chatP = api.getChat().catch(e => {
    console.warn('[loadFromServer] getChat failed, fallback empty:', e && (e.errMsg || e));
    return { messages: [] };
  });
  return Promise.all([api.getData(), chatP]).then(([res, chatRes]) => {
    // 竞态防护：GET 发出后发生过本地写（打卡等）或保存仍在途——
    // 该响应是不含新写的旧快照，直接应用会抹掉用户刚做的操作，丢弃。
    if (lastLocalWriteAt > getDispatchedAt || saveInFlight > 0) {
      console.warn('[loadFromServer] 丢弃旧快照响应（本地有更新的写入在途）');
      return { data: data, skippedRace: true };
    }
    if (res.needClaim) {
      data = getDefaultData();
      return { needClaim: true, openid: res.openid };
    }

    data = mergeSeed(res.data || {});
    // 用独立集合的 chat 覆盖（合并期间可能从 users_data 读到残留的旧 chatHistory，丢弃它）
    if (chatRes && Array.isArray(chatRes.messages)) {
      data.chatHistory = chatRes.messages;
    }
    _saveToCache();
    _fireRefreshed();
    return { data: data };
  });
}

function mergeSeed(serverData) {
  const seed = getDefaultData();
  const merged = {
    habits: Array.isArray(serverData.habits) ? serverData.habits : seed.habits,
    checkins: Array.isArray(serverData.checkins) ? serverData.checkins : seed.checkins,
    chatHistory: Array.isArray(serverData.chatHistory) ? serverData.chatHistory : seed.chatHistory,
    settings: Object.assign({}, seed.settings, serverData.settings || {},
      { reminderTimes: Object.assign({}, seed.settings.reminderTimes, (serverData.settings || {}).reminderTimes || {}) }
    ),
    taskLogs: Array.isArray(serverData.taskLogs) ? serverData.taskLogs : seed.taskLogs,
    aiPlans: Array.isArray(serverData.aiPlans) ? serverData.aiPlans : seed.aiPlans,
    fitnessSeedVersion: seed.fitnessSeedVersion,
    version: serverData.version || seed.version
  };
  // 服务端数据加载后立即裁一次，防止之前已经写入的巨型 chatHistory/aiPlans/taskLogs
  // 撑爆本地内存或下次 saveToServer 时上传超 1MB
  const beforeSize = estimateSize(merged);
  const trimmed = trimForUpload(merged);
  merged.chatHistory = trimmed.chatHistory;
  merged.taskLogs = trimmed.taskLogs;
  merged.aiPlans = trimmed.aiPlans;
  const afterSize = estimateSize(merged);
  console.warn('[loadFromServer] size', beforeSize, '->', afterSize, {
    chat: (merged.chatHistory || []).length,
    tasks: (merged.taskLogs || []).length,
    plans: (merged.aiPlans || []).length
  });
  return merged;
}

// ----- Habit CRUD -----
function addHabit(habit) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  habit.id = habit.id || uid();
  habit.createdAt = habit.createdAt || todayStr();
  if (!habit.plan) habit.plan = { items: [] };
  if (!habit.weekdays) habit.weekdays = [];
  if (!habit.reminder) habit.reminder = '';
  if (!habit.frequency) habit.frequency = 'daily';
  data.habits.push(habit);
  return saveToServer();
}

function updateHabit(habitId, updates) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  const idx = data.habits.findIndex(h => h.id === habitId);
  if (idx === -1) return Promise.reject(new Error('Habit not found'));
  Object.assign(data.habits[idx], updates);
  return saveToServer();
}

// 拖拽排序：按传入的 id 顺序重排 data.habits（其他列表读同一份数组，顺序随之生效）
function reorderHabits(orderedIds) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  const ids = Array.isArray(orderedIds) ? orderedIds : [];
  if (ids.length === 0) return Promise.resolve();
  const byId = {};
  data.habits.forEach(h => { byId[h.id] = h; });
  const next = [];
  ids.forEach(id => { if (byId[id]) { next.push(byId[id]); delete byId[id]; } });
  // 保底：未出现在 ids 里的习惯（理论上不会有）追加到末尾，不丢数据
  data.habits.forEach(h => { if (byId[h.id]) next.push(h); });
  data.habits = next;
  return saveToServer();
}

function deleteHabit(habitId) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  data.habits = data.habits.filter(h => h.id !== habitId);
  data.checkins = data.checkins.filter(c => c.habitId !== habitId);
  // 顺便清掉云端 reminders 里对应记录（失败不阻塞主流程）
  api.saveReminder({ habitId: habitId, del: true }).catch(() => {});
  return saveToServer();
}

function saveReminderConfig(habit) {
  return api.saveReminder({
    habitId: habit.id,
    habitName: habit.name,
    time: habit.reminder,
    frequency: habit.frequency || 'daily',
    weekdays: habit.weekdays || []
  });
}

function removeReminderConfig(habitId) {
  return api.saveReminder({ habitId: habitId, del: true });
}

// ----- Checkin -----
function isCheckedInToday(habitId) {
  const t = todayStr();
  return data ? data.checkins.some(c => c.habitId === habitId && c.date === t) : false;
}

function toggleCheckin(habitId, note, selectedItems) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  const t = todayStr();
  const existingIdx = data.checkins.findIndex(c => c.habitId === habitId && c.date === t);
  if (existingIdx !== -1) {
    data.checkins.splice(existingIdx, 1);
  } else {
    data.checkins.push({
      id: uid(),
      habitId: habitId,
      date: t,
      note: note || '',
      selectedItems: Array.isArray(selectedItems) ? selectedItems : [],
      createdAt: new Date().toISOString()
    });
  }
  return saveToServer();
}

function addCheckin(habitId, date, note, selectedItems) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  data.checkins.push({
    id: uid(),
    habitId: habitId,
    date: date,
    note: note || '',
    selectedItems: Array.isArray(selectedItems) ? selectedItems : [],
    createdAt: new Date().toISOString(),
    isMakeup: date !== todayStr()
  });
  return saveToServer();
}

function deleteCheckin(checkinId) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  data.checkins = data.checkins.filter(c => c.id !== checkinId);
  return saveToServer();
}

// ----- 频率：某天是否「应打卡」 -----
// frequency: daily 每天 / weekdays 工作日(周一至周五) / custom 自定义 weekdays(1=周一)
// 返回 true = 这天该打卡（日历/统计/提醒按此判定）；false = 不应打卡（日历置灰，但当天仍可打卡）
function isDueDay(habit, dateStr) {
  if (!habit) return false;
  const freq = habit.frequency || 'daily';
  if (freq === 'weekdays') {
    const wd = new Date(dateStr).getDay(); // 0=周日,1..6=周一..周六
    return wd >= 1 && wd <= 5;
  }
  if (freq === 'custom') {
    const wds = Array.isArray(habit.weekdays) ? habit.weekdays : [];
    if (wds.length === 0) return true; // 未选星期视为每天
    const wd = new Date(dateStr).getDay(); // 0=周日 → 转 7
    const w = wd === 0 ? 7 : wd;
    return wds.indexOf(w) !== -1;
  }
  return true; // daily
}

// 某日期区间内习惯的「应打卡天数」（按频率算，排除创建之前的日子）
function dueCountInRange(habit, startStr, endStr) {
  if (!habit) return 0;
  const created = habit.createdAt || startStr;
  let start = startStr;
  if (created > start) start = created.slice(0, 10);
  if (start > endStr) return 0;
  let n = 0;
  const d = new Date(start + 'T00:00:00');
  const end = new Date(endStr + 'T00:00:00');
  while (d <= end) {
    const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (isDueDay(habit, ds)) n++;
    d.setDate(d.getDate() + 1);
  }
  return n;
}

// ----- Streak -----
function calcStreak(habitId) {
  if (!data) return 0;
  const habit = data.habits.find(h => h.id === habitId);
  let streak = 0;
  const t = todayStr();
  const checkedToday = data.checkins.some(c => c.habitId === habitId && c.date === t);
  let cursor = checkedToday ? t : prevDay(t);
  // 频率感知：扫描时跳过「不应打卡」的日子，但那天若打卡了也算（用户自愿打的）
  while (true) {
    const hit = data.checkins.some(c => c.habitId === habitId && c.date === cursor);
    if (hit) { streak++; cursor = prevDay(cursor); continue; }
    if (habit && !isDueDay(habit, cursor)) { cursor = prevDay(cursor); continue; }
    break;
  }
  return streak;
}

function getLongestStreak(habitId) {
  if (!data) return 0;
  const habit = data.habits.find(h => h.id === habitId);
  const dates = [...new Set(
    data.checkins.filter(c => c.habitId === habitId).map(c => c.date)
  )].sort();
  if (dates.length === 0) return 0;
  let max = 1, cur = 1;
  for (let i = 1; i < dates.length; i++) {
    // 从上一打卡日往后走：中间只允许「不应打卡」的假期；遇到应打卡却没打的日 → 断
    let cursor = dates[i - 1];
    let broken = false;
    const end = dates[i];
    while (true) {
      const next = new Date(new Date(cursor + 'T00:00:00').getTime() + 86400000);
      cursor = next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0') + '-' + String(next.getDate()).padStart(2, '0');
      if (cursor >= end) break;
      if (habit && !isDueDay(habit, cursor)) continue;
      broken = true; break;
    }
    if (!broken) { cur++; max = Math.max(max, cur); }
    else { cur = 1; }
  }
  return max;
}

function getMaxStreak() {
  if (!data) return 0;
  let max = 0;
  data.habits.forEach(h => { const s = calcStreak(h.id); if (s > max) max = s; });
  return max;
}

// ----- Settings -----
function updateSettings(updates) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  Object.assign(data.settings, updates);
  return saveToServer();
}

function resetData() {
  data = getDefaultData();
  return Promise.all([saveToServer(), saveChat()]);
}

function importData(newData) {
  if (!newData || typeof newData !== 'object') {
    return Promise.reject(new Error('数据格式不正确'));
  }
  const base = getDefaultData();
  const merged = Object.assign({}, base, newData, {
    habits: Array.isArray(newData.habits) ? newData.habits : [],
    checkins: Array.isArray(newData.checkins) ? newData.checkins : [],
    chatHistory: Array.isArray(newData.chatHistory) ? newData.chatHistory : [],
    settings: Object.assign({}, base.settings, newData.settings || {})
  });
  data = merged;
  return Promise.all([saveToServer(), saveChat()]);
}

// ----- AI Chat -----
function sendChatMessage(message) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  const payload = {
    message: message,
    habits: data.habits,
    checkins: data.checkins,
    settings: data.settings,
    chatHistory: data.chatHistory.slice(-20)  // last 20 messages for context
  };
  return api.sendChat(payload).then(response => {
    // Append to history
    data.chatHistory.push(
      { role: 'user', content: message, time: new Date().toISOString() },
      { role: 'assistant', content: response.reply, time: new Date().toISOString() }
    );
    // Process action
    // 打卡/取消打卡属于对用户事实数据的写入，AI 可能幻觉编造（线上已发生），
    // 不再自动执行：标记 pendingConfirm 交给前端弹确认按钮，用户点「确认」
    // 才真正写入。其余 action（建习惯/改计划/跳转）保持自动执行。
    const CONFIRM_TYPES = ['checkin', 'cancel_checkin'];
    let dataChanged = false;
    if (response.action) {
      if (CONFIRM_TYPES.indexOf(response.action.type) !== -1) {
        response.pendingConfirm = true;
      } else {
        processAction(response.action);
        dataChanged = true;
      }
    }
    // Trim history — 保持与 UPLOAD_LIMITS.chatHistory 一致
    if (data.chatHistory.length > UPLOAD_LIMITS.chatHistory) {
      data.chatHistory = data.chatHistory.slice(-UPLOAD_LIMITS.chatHistory);
    }
    // 聊天记录存独立集合；只有 action 改动了核心数据才再存一次主数据
    const saves = [saveChat()];
    if (dataChanged) saves.push(saveToServer());
    return Promise.all(saves).then(() => response);
  });
}

// 用户在聊天页对 pendingConfirm 的 action 点了「确认」后调用：
// 此时写入是用户明示同意的，执行并持久化。
function executeConfirmedAction(action) {
  if (!data) return Promise.reject(new Error('Data not loaded'));
  processAction(action);
  return saveToServer();
}

function processAction(action) {
  if (!data || !action) return;
  switch (action.type) {
    case 'checkin': {
      const hid = action.data && action.data.habitId;
      if (hid && !isCheckedInToday(hid)) {
        data.checkins.push({
          id: uid(),
          habitId: hid,
          date: todayStr(),
          note: (action.data && action.data.note) || '',
          createdAt: new Date().toISOString()
        });
      }
      break;
    }
    case 'cancel_checkin': {
      const cid = action.data && action.data.habitId;
      if (cid) {
        data.checkins = data.checkins.filter(
          c => !(c.habitId === cid && c.date === todayStr())
        );
      }
      break;
    }
    case 'create_habit': {
      const d = action.data || {};
      const name = (d.name != null ? String(d.name) : '').trim();
      if (name) {
        const validIcon = HABIT_EMOJIS.hasOwnProperty(d.icon);
        // 合法频率与编辑页一致：daily / weekdays / custom（历史 weekly 归一为 weekdays）
        let freq = ['daily', 'weekdays', 'custom'].indexOf(d.frequency) !== -1 ? d.frequency : 'daily';
        if (d.frequency === 'weekly') freq = 'weekdays';
        const COLORS = ['#6366f1','#8b5cf6','#ec4899','#f97316','#f59e0b','#10b981','#14b8a6','#0d9488','#3b82f6','#ef4444','#84cc16','#eab308'];
        const rawItems = (d.plan && Array.isArray(d.plan.items)) ? d.plan.items : [];
        const items = rawItems.map((it, i) => ({
          text: typeof it.text === 'string' ? it.text : '',
          color: typeof it.color === 'string' && it.color ? it.color : COLORS[i % COLORS.length]
        })).filter(it => it.text);
        const habit = {
          id: uid(),
          name: name.slice(0, 20),
          icon: validIcon ? d.icon : 'target',
          color: typeof d.color === 'string' ? d.color : '#6366f1',
          frequency: freq,
          weekdays: freq === 'custom' && Array.isArray(d.weekdays) ? d.weekdays : [],
          reminder: typeof d.reminder === 'string' ? d.reminder : '',
          plan: { items: items },
          createdAt: todayStr()
        };
        data.habits.push(habit);
      }
      break;
    }
    case 'plan_update': {
      if (action.data && action.data.habitId && action.data.plan) {
        const h = data.habits.find(h => h.id === action.data.habitId);
        if (h) h.plan = action.data.plan;
      }
      break;
    }
  }
}

// ----- Stress test (dev only) -----
// 给压测用：构造一份接近 / 超过 1MB 的数据，看 trimForUpload 能否压住。
// 默认 dry run：只看 trim 后大小，不真调 save、不写服务端。
// opts.realSave=true 时真调 saveToServer，前后备份恢复，服务端会被写一次假数据再恢复。
function __stressTest(opts) {
  opts = opts || {};
  if (!data) {
    console.warn('[stress] data not loaded, run loadFromServer first');
    return Promise.resolve({ error: 'data not loaded' });
  }
  const backup = JSON.parse(JSON.stringify(data));

  // 注入大数据：模拟真实膨胀场景，按放宽后的上限灌满
  data.settings = data.settings || {};
  data.settings.fitnessProfile = 'A'.repeat(200 * 1024);  // 200KB - 模拟 AI 写了超长档案
  data.settings.slogan = 'S'.repeat(10000);  // 10KB slogan

  data.chatHistory = [];
  for (let i = 0; i < 80; i++) {
    data.chatHistory.push({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: 'B'.repeat(4000),  // 4KB per msg
      time: new Date(Date.now() - i * 60000).toISOString()
    });
  }

  data.aiPlans = [];
  for (let i = 0; i < 50; i++) {
    data.aiPlans.push({
      id: 'plan_' + i,
      createdAt: new Date(Date.now() - i * 86400000).toISOString(),
      name: 'plan ' + i,
      content: 'C'.repeat(8000)  // 8KB per plan
    });
  }

  data.taskLogs = [];
  for (let i = 0; i < 200; i++) {
    data.taskLogs.push({
      id: 'log_' + i,
      action: 'D'.repeat(1000),
      time: new Date(Date.now() - i * 3600000).toISOString()
    });
  }

  const rawSize = estimateSize(data);
  console.warn('[stress] INJECTED raw size:', rawSize, '(' + (rawSize / 1024).toFixed(1) + ' KB)');

  const trimmed = trimForUpload(data);
  const trimmedSize = estimateSize(trimmed);
  console.warn('[stress] TRIMMED size:', trimmedSize, '(' + (trimmedSize / 1024).toFixed(1) + ' KB)');
  console.warn('[stress] TRIMMED fields:', {
    chatHistory: (trimmed.chatHistory || []).length + ' items',
    taskLogs: (trimmed.taskLogs || []).length + ' items',
    aiPlans: (trimmed.aiPlans || []).length + ' items',
    settings: estimateSize(trimmed.settings) + ' B',
    settingsFields: Object.keys(trimmed.settings || {}).reduce((acc, k) => {
      acc[k] = estimateSize(trimmed.settings[k]);
      return acc;
    }, {})
  });

  if (!opts.realSave) {
    data = backup;
    console.warn('[stress] DRY RUN done, no server write. data restored locally.');
    return Promise.resolve({ rawSize, trimmedSize, mode: 'dry' });
  }

  console.warn('[stress] REAL SAVE starting...');
  return saveToServer().then(
    () => {
      console.warn('[stress] REAL SAVE OK');
      data = backup;
      return saveToServer().then(() => {
        console.warn('[stress] data restored to server');
        return { rawSize, trimmedSize, mode: 'real', saveResult: 'ok' };
      });
    },
    (err) => {
      console.error('[stress] REAL SAVE FAILED:', err);
      data = backup;
      return saveToServer().then(() => {
        console.warn('[stress] data restored to server after failure');
        return { rawSize, trimmedSize, mode: 'real', saveResult: 'fail', error: err };
      });
    }
  );
}

// 习惯图标：16 个单色线性 SVG，走 class（wxss 里 background-image inline svg 定色），
// 不再用 emoji 渲染。icon 字段存的仍是这 16 个 key（数据不动）。
const HABIT_ICON_KEYS = ['fitness','book','water','stretch','moon','music','pen','apple','run','palette','note','pill','leaf','sun','target','heart'];
function habitIconClass(value) {
  return HABIT_ICON_KEYS.indexOf(value) !== -1 ? 'habit-ico-' + value : 'habit-ico-target';
}
// 兼容保留：老数据/未知 key 时退化为文字（A3：没有图标资源就退化为文字）
const HABIT_EMOJIS = {fitness:'🏋️',book:'📖',water:'💧',stretch:'🧘',music:'🎵',pen:'✍️',moon:'🌙',apple:'🍎',run:'🏃',palette:'🎨',note:'📝',pill:'💊',leaf:'🌿',sun:'☀️',target:'🎯',heart:'❤️'};
function habitEmoji(value) { return HABIT_EMOJIS[value] || value || '🎯'; }

module.exports = {
  habitEmoji,
  habitIconClass,
  HABIT_ICON_KEYS,
  getDefaultData,
  loadFromCache,
  loadFromServer,
  saveToServer,
  saveChat,
  onRefreshed,
  isLoaded,
  getData, getHabits, getCheckins, getSettings, getChatHistory,
  addHabit, updateHabit, deleteHabit, reorderHabits,
  isCheckedInToday, toggleCheckin, addCheckin, deleteCheckin,
  isDueDay, dueCountInRange,
  calcStreak, getLongestStreak, getMaxStreak,
  updateSettings,
  resetData, importData,
  sendChatMessage,
  executeConfirmedAction,
  saveReminderConfig, removeReminderConfig,
  todayStr,
  __stressTest
};
