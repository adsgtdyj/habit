const { TAB_MAP } = require('../../utils/constants.js');
const store = require('../../utils/store.js');
const subscribe = require('../../utils/subscribe.js');
const config = require('../../utils/config.js');

const DUO_MESSAGES = {
  warm: [
    { msg: '今天还没打卡呢~', sub: '坚持就是胜利，你可以的' },
    { msg: '想你了', sub: '你的习惯在等你回来~' },
    { msg: '加油加油', sub: '你已经坚持了{streak}天，别断哦~' }
  ],
  sassy: [
    { msg: '哦？又来了？', sub: '我还以为你已经放弃了呢~' },
    { msg: '你可真是个大忙人', sub: '连1分钟打卡的时间都没有？' },
    { msg: '连胜{streak}天呢', sub: '可惜今天就要归零了，呵~' }
  ],
  threat: [
    { msg: '你的连胜火焰快灭了', sub: '{streak}天的努力，真的要放弃吗？' },
    { msg: '最后警告', sub: '再不打卡，连胜就没了' },
    { msg: '我数到3', sub: '1... 2... 赶紧去打卡' }
  ],
  celebrate: [
    { msg: '太棒了', sub: '又完成一天，你是最棒的' },
    { msg: '连胜{streak}天', sub: '你简直是个自律机器' },
    { msg: '哇哦~', sub: '今天的你也在闪闪发光' }
  ]
};

Page({
  data: {
    aiEnabled: config.AI_ENABLED,
    statusH: '44px',
    loading: true,
    todayStr: '',
    dateLabel: '',
    greeting: '',
    totalStreak: 0,
    uncheckedCount: 0,
    reminderText: '',
    reminderNext: null,
    dragId: '',
    habits: [],
    showEmpty: false,
    // 打卡弹窗
    checkinVisible: false,
    checkinHabit: null,
    checkinNote: '',
    checkinIsDone: false,
    currentCheckinId: '',
    checkinPlanItems: [],
    checkinSelectedItems: [],
    // 劝留弹窗
    duoVisible: false,
    duoMsg: '',
    duoSub: '',
    // 成功动效
    successVisible: false,
    successStreak: 0,
    successMsg: '',
    // 每日打卡引导弹窗
    reminderPromptVisible: false,
    reminderHabits: []
  },

  onLoad() {
    const sys = wx.getWindowInfo();
    this.setData({ statusH: (sys.statusBarHeight || 44) + 'px' });
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    // 活跃期尽量囤额度留给空窗期消费；未勾「总是保持以上选择」时内部会自己跳过
    subscribe.refillSilently();
    const app = getApp();
    if (app.globalData.loggedIn) {
      this._refreshData();
      this._subscribeRefresh();
      return;
    }
    if (app.globalData.initPromise) {
      app.globalData.initPromise.then(res => {
        if (res && res.status === 'error') {
          wx.showToast({ title: res.message || '初始化失败', icon: 'none' });
        }
        this._refreshData();
        this._subscribeRefresh();
      });
    } else {
      this._refreshData();
      this._subscribeRefresh();
    }
  },

  onHide() {
    if (this._unsubscribeRefresh) {
      this._unsubscribeRefresh();
      this._unsubscribeRefresh = null;
    }
  },

  onUnload() {
    if (this._unsubscribeRefresh) {
      this._unsubscribeRefresh();
      this._unsubscribeRefresh = null;
    }
  },

  // 订阅服务端后台刷新：缓存秒开后，云端数据回来时自动重渲染
  _subscribeRefresh() {
    if (this._unsubscribeRefresh) return;
    this._unsubscribeRefresh = store.onRefreshed(() => {
      this._refreshData();
    });
  },

  _refreshData() {
    if (!getApp().globalData.ready) {
      this.setData({ loading: true });
      return;
    }
    const habits = store.getHabits();
    const today = store.todayStr();
    const enriched = habits.map(h => ({
      ...h,
      iconClass: store.habitIconClass(h.icon),
      streak: store.calcStreak(h.id),
      checkedToday: store.isCheckedInToday(h.id),
      dueToday: store.isDueDay(h, today),
      lastNote: this._getLastNote(h.id)
    }));
    const maxStreak = Math.max(0, ...enriched.map(h => h.streak));
    // 未打卡数只数「今天应打卡」的习惯（频率为工作日/自定义的习惯今天不该打卡就不算欠账）
    const unchecked = enriched.filter(h => h.dueToday && !h.checkedToday).length;
    const reminderHabits = habits.filter(h => h.reminder);
    // 精简提醒：卡片只显示「最近一条要打的」——
    //   · 已到点还没打的 → 优先显示（取最早那条）
    //   · 都没到点 → 显示时间最近的下一条
    //   · 今天不该打卡的习惯不参与提醒
    const now = new Date();
    const nowHM = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const dueReminders = reminderHabits
      .filter(h => store.isDueDay(h, today) && !store.isCheckedInToday(h.id))
      .sort((a, b) => String(a.reminder).localeCompare(String(b.reminder)));
    const overdue = dueReminders.filter(h => String(h.reminder) <= nowHM);
    const upcoming = dueReminders.filter(h => String(h.reminder) > nowHM);
    // 有已到点的 → 取最早那条（最该去打）；没有 → 取下一条最近的
    const nextReminder = overdue.length > 0 ? overdue[0] : (upcoming.length > 0 ? upcoming[0] : null);
    const reminderNext = nextReminder ? {
      id: nextReminder.id,
      name: nextReminder.name,
      reminder: nextReminder.reminder,
      overdue: overdue.length > 0,
      iconClass: store.habitIconClass(nextReminder.icon)
    } : null;
    const reminderText = reminderHabits.length > 0
      ? reminderHabits.map(h => h.reminder + ' ' + h.name).join(' · ')
      : '暂无提醒';

    this.setData({
      loading: false,
      habits: enriched,
      todayStr: today,
      dateLabel: this._fmtDate(),
      greeting: this._getGreeting(),
      totalStreak: maxStreak,
      uncheckedCount: unchecked,
      reminderText: reminderText,
      reminderNext: reminderNext,
      showEmpty: habits.length === 0
    });
    this._maybeShowReminderPrompt();
  },

  _getGreeting() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 9) return '早上好';
    if (h < 12) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  },

  _getLastNote(habitId) {
    const checkins = store.getCheckins()
      .filter(c => c.habitId === habitId)
      .sort((a, b) => b.date.localeCompare(a.date));
    if (checkins.length === 0) return '暂无记录';
    const last = checkins[0];
    // 标签用真实日期，不预设"昨天"——上次记录可能是任何一天
    let label;
    if (last.date === store.todayStr()) {
      label = '今日记';
    } else {
      const m = Number(last.date.slice(5, 7));
      const d = Number(last.date.slice(8, 10));
      label = '上次记(' + m + '月' + d + '日)';
    }
    return label + '：' + (last.note || '无备注');
  },

  _fmtDate() {
    const d = new Date();
    const weekNames = ['日', '一', '二', '三', '四', '五', '六'];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + weekNames[d.getDay()];
  },

  // ========== 打卡弹窗 ==========
  onHabitTap(e) {
    const habitId = e.currentTarget.dataset.id;
    this._openCheckinSheet(habitId);
  },

  onQuickCheckin(e) {
    const habitId = e.currentTarget.dataset.id;
    this._openCheckinSheet(habitId);
  },

  // ========== 长按拖拽排序 ==========
  // 交互：长按卡片进入拖拽态（触发震动）；手指上下移动时按所经过卡片高度交换顺序；
  // 松手调 store.reorderHabits 持久化（全站共用同一份 habits 数组，其他列表顺序自动跟着变）。
  onHabitLongPress(e) {
    const id = e.currentTarget.dataset.id;
    const idx = Number(e.currentTarget.dataset.index);
    if (!id || isNaN(idx)) return;
    if (this.data.habits.length <= 1) return;
    // longpress 事件不一定带 touches → 用 touchstart 时记下的起点兜底
    const startY = this._touchStartY != null ? this._touchStartY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
    this._drag = { index: idx, id: id, startY: startY, lastY: startY };
    this.setData({ dragId: id });
    if (wx.vibrateShort) wx.vibrateShort({ type: 'light' });
  },

  onHabitTouchStart(e) {
    // 记录触摸起点（长按触发时可能拿不到 touches，用这个兜底）
    if (e.touches && e.touches[0]) {
      this._touchStartY = e.touches[0].clientY;
    }
  },

  onHabitTouchMove(e) {
    if (!this.data.dragId || !e.touches || !e.touches[0]) return;
    const y = e.touches[0].clientY;
    const prevY = this._drag.lastY != null ? this._drag.lastY : this._drag.startY;
    const CARD_H = 150; // 卡片高度（rpx→px 约 150px，容错足够）
    const dy = y - prevY;
    if (Math.abs(dy) < CARD_H * 0.5) return;
    const dir = dy > 0 ? 1 : -1; // 向下拖 → 往后挪
    const from = this._drag.index;
    const to = from + dir;
    if (to < 0 || to >= this.data.habits.length) return;
    const list = this.data.habits.slice();
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    this._drag.index = to;
    this._drag.lastY = y;
    this.setData({ habits: list });
  },

  onHabitTouchEnd() {
    this._touchStartY = null;
    if (!this.data.dragId) return;
    const ids = this.data.habits.map(h => h.id);
    this.setData({ dragId: '' });
    this._drag = null;
    // 持久化新顺序；失败提示但仍保留本地顺序（下次刷新会回原样）
    store.reorderHabits(ids).catch(() => {
      wx.showToast({ title: '排序未保存到云端', icon: 'none' });
    });
  },

  _openCheckinSheet(habitId) {
    const habit = this.data.habits.find(h => h.id === habitId);
    if (!habit) return;
    const today = store.todayStr();
    const todayCheckins = store.getCheckins().filter(c => c.habitId === habitId && c.date === today);
    const isDone = todayCheckins.length > 0;
    const planItems = (habit.plan && Array.isArray(habit.plan.items)) ? habit.plan.items : [];
    const existingSelected = (isDone && Array.isArray(todayCheckins[0].selectedItems)) ? todayCheckins[0].selectedItems : [];
    const selectedTexts = existingSelected.map(s => s.text);
    const planItemsView = planItems.map(p => ({
      text: p.text,
      color: p.color || '#6366f1',
      isSelected: selectedTexts.indexOf(p.text) !== -1
    }));
    this.setData({
      checkinVisible: true,
      checkinHabit: habit,
      checkinIsDone: isDone,
      checkinNote: isDone ? (todayCheckins[0].note || '') : '',
      currentCheckinId: isDone ? todayCheckins[0].id : '',
      checkinPlanItems: planItemsView,
      checkinSelectedItems: existingSelected
    });
  },

  onCheckinNoteInput(e) {
    this.setData({ checkinNote: e.detail.value });
  },

  onCheckinItemToggle(e) {
    const text = e.currentTarget.dataset.text;
    if (!text) return;
    const planItems = this.data.checkinPlanItems.map(p => {
      if (p.text === text) return Object.assign({}, p, { isSelected: !p.isSelected });
      return p;
    });
    const selectedItems = planItems.filter(p => p.isSelected).map(p => ({ text: p.text, color: p.color }));
    this.setData({ checkinPlanItems: planItems, checkinSelectedItems: selectedItems });
  },

  onCheckinConfirm() {
    const { checkinHabit, checkinNote, checkinIsDone, currentCheckinId, checkinSelectedItems } = this.data;
    if (!checkinHabit) return;
    // 数据未就绪（冷启动瞬间）：明确提示而非静默失败
    if (!store.isLoaded()) {
      wx.showToast({ title: '数据加载中，稍等一秒再打卡', icon: 'none' });
      return;
    }
    // 防双击/重入：确认后立即把 checkinHabit 置空（setData 是异步的，快速双击会带着旧
    // checkinIsDone=false 再进一次，toggleCheckin 会把刚打的卡撤销掉）。置空后重入直接 return。
    if (this._checkinBusy) return;
    if (checkinIsDone) {
      // 更新备注 + 完成项（乐观更新：本地同步改完立即反馈，云端保存后台进行）
      const data = store.getData();
      const c = data.checkins.find(x => x.id === currentCheckinId);
      if (c) {
        c.note = (checkinNote || '').trim();
        c.selectedItems = checkinSelectedItems || [];
        this.setData({ checkinVisible: false, checkinHabit: null });
        this._refreshData();
        store.saveToServer().then(() => {
          wx.showToast({ title: '已更新', icon: 'success' });
        }).catch(() => wx.showToast({ title: '已保存到本机，云端同步失败', icon: 'none', duration: 2500 }));
      }
      return;
    }
    this._checkinBusy = true;
    // 微信限制：订阅授权窗必须由用户点击同步触发（setTimeout/回调后再调会报
    // can only be invoked by user TAP gesture），所以先弹授权，再走打卡流程。
    const subPromise = checkinHabit.reminder ? subscribe.refillOnTap() : Promise.resolve(0);
    // 乐观更新：toggleCheckin 的本地变更是同步完成的，UI 无需等 51KB 整包
    // PUT 云端往返（1-3 秒）才反馈——立即关面板、刷新、播放动效，失败再提示。
    const saveP = store.toggleCheckin(checkinHabit.id, (checkinNote || '').trim(), checkinSelectedItems || []);
    this.setData({ checkinVisible: false, checkinHabit: null });
    this._refreshData();
    this._showCheckinSuccess(checkinHabit.id);
    this._checkinBusy = false;
    saveP.catch((err) => {
      console.error('checkin save fail', err);
      wx.showToast({ title: '打卡已记录，云端同步失败', icon: 'none', duration: 2500 });
    });
    subPromise.catch(() => {});
  },

  onCheckinUndo() {
    const { checkinHabit } = this.data;
    if (!checkinHabit) return;
    if (!store.isLoaded()) {
      wx.showToast({ title: '数据加载中，请稍后重试', icon: 'none' });
      return;
    }
    const saveP = store.toggleCheckin(checkinHabit.id, '');
    this._refreshData();
    saveP.catch((err) => {
      console.error('undo save fail', err);
      wx.showToast({ title: '已取消，云端同步失败', icon: 'none', duration: 2500 });
    });
  },

  onCheckinAskCoach() {
    const { checkinHabit } = this.data;
    if (checkinHabit) getApp().globalData.pendingHabitId = checkinHabit.id;
    this.setData({ checkinVisible: false });
    wx.switchTab({ url: '/pages/assistant/assistant' });
  },

  onCheckinLater() {
    // 触发劝留弹窗
    const { checkinHabit } = this.data;
    const styles = ['warm', 'sassy', 'threat'];
    const style = styles[Math.floor(Math.random() * styles.length)];
    const msgs = DUO_MESSAGES[style];
    const msg = msgs[Math.floor(Math.random() * msgs.length)];
    const streak = checkinHabit ? store.calcStreak(checkinHabit.id) : 0;
    this.setData({
      checkinVisible: false,
      duoVisible: true,
      duoMsg: msg.msg.replace('{streak}', streak),
      duoSub: msg.sub.replace('{streak}', streak)
    });
  },

  onCheckinSkip() {
    this.setData({ checkinVisible: false });
  },

  onCheckinClose() {
    this.setData({ checkinVisible: false });
  },

  onDuoGoCheckin() {
    // 回到打卡弹窗
    this.setData({ duoVisible: false });
    if (this.data.checkinHabit) {
      this.setData({ checkinVisible: true });
    }
  },

  onDuoSkipToday() {
    this.setData({ duoVisible: false });
  },

  // ========== 成功动效 ==========
  _showCheckinSuccess(habitId) {
    const streak = store.calcStreak(habitId);
    const msgs = DUO_MESSAGES.celebrate;
    const msg = msgs[Math.floor(Math.random() * msgs.length)];
    this.setData({
      successVisible: true,
      successStreak: streak,
      successMsg: msg.sub.replace('{streak}', streak)
    });
    clearTimeout(this._successTimer);
    this._successTimer = setTimeout(() => {
      this.setData({ successVisible: false });
    }, 2400);
  },

  onSuccessTap() {
    clearTimeout(this._successTimer);
    this.setData({ successVisible: false });
  },

  // ========== 其他 ==========
  onAiLinkTap(e) {
    const habitId = e.currentTarget.dataset.id;
    if (habitId) getApp().globalData.pendingHabitId = habitId;
    wx.switchTab({ url: '/pages/assistant/assistant' });
  },

  onFabTap() {
    wx.navigateTo({ url: '/pages/habit-edit/habit-edit' });
  },

  onEmptyCreate() {
    wx.navigateTo({ url: '/pages/habit-edit/habit-edit' });
  },

  onTab(e) {
    const t = e.currentTarget.dataset.tab;
    if (t === 'index') return;
    wx.switchTab({ url: TAB_MAP[t] });
  },

  _noopTap() {},

  // 每日首次打开：弹打卡引导（按提醒时间+当前时间筛当日未打卡习惯）
  _maybeShowReminderPrompt() {
    const today = store.todayStr();
    let lastPromptDate = '';
    try { lastPromptDate = wx.getStorageSync('habit_last_prompt_date') || ''; } catch (e) {}
    if (lastPromptDate === today) return;  // 今天已经弹过

    const now = new Date();
    const nowHM = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const habits = store.getHabits();
    const due = habits
      .filter(h => h.reminder && h.reminder <= nowHM && !store.isCheckedInToday(h.id) && store.isDueDay(h, today))
      .map(h => ({
        id: h.id,
        name: h.name,
        iconClass: store.habitIconClass(h.icon),
        color: h.color || '#6366f1',
        reminder: h.reminder
      }));

    try { wx.setStorageSync('habit_last_prompt_date', today); } catch (e) {}
    if (due.length === 0) return;
    this.setData({ reminderPromptVisible: true, reminderHabits: due });
  },

  onReminderRowTap(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ reminderPromptVisible: false });
    if (id) this._openCheckinSheet(id);
  },

  onReminderPromptDismiss() {
    this.setData({ reminderPromptVisible: false });
  }
});
