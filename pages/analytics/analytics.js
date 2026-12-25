const { TAB_MAP } = require('../../utils/constants.js');
const store = require('../../utils/store.js');
const config = require('../../utils/config.js');

Page({
  data: {
    aiEnabled: config.AI_ENABLED,
    statusH: '44px',
    active: 'analytics',
    loading: true,
    weekRate: '0%',
    weekTrend: '',
    longestStreak: 0,
    totalCheckins: 0,
    monthCheckins: 0,
    activeHabits: 0,
    winTotal: 0,
    totalStreak: 0,
    weekTotal: 0,
    weekAvg: '0',
    weekDays: [],
    habitRates: [],
    insights: [],
    itemStats: []
  },

  onLoad() {
    const sys = wx.getWindowInfo();
    this.setData({ statusH: (sys.statusBarHeight || 44) + 'px' });
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this._compute();
  },

  _compute() {
    if (!getApp().globalData.ready) return;
    const habits = store.getHabits();
    const checkins = store.getCheckins();
    const today = store.todayStr();

    const weekDays = this._buildWeek(checkins, habits);
    const weekTotal = weekDays.reduce((s, d) => s + d.count, 0);
    const weekPossible = habits.length * 7;
    const weekRate = weekPossible > 0 ? Math.round(weekTotal / weekPossible * 100) : 0;

    let longestStreak = 0;
    habits.forEach(h => {
      const ls = store.getLongestStreak(h.id);
      if (ls > longestStreak) longestStreak = ls;
    });

    const monthPrefix = today.slice(0, 7);
    const monthCount = checkins.filter(c => c.date.startsWith(monthPrefix)).length;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    // 本地日期拼接，不用 toISOString()——那是 UTC 日期，北京 00:00-08:00 会差一天
    const cutoff = thirtyDaysAgo.getFullYear() + '-' +
      String(thirtyDaysAgo.getMonth() + 1).padStart(2, '0') + '-' +
      String(thirtyDaysAgo.getDate()).padStart(2, '0');
    // 近 30 天窗口（含今天）：分子 = 窗口内该习惯打卡数（含非应打卡日主动打的）
    // 分母 = 窗口内应打卡天数 + 非应打卡日但已打卡的天数（应打卡日+主动打卡日，口径统一）
    // 频率：daily 每天 / weekdays 周一至周五 / custom 自定义星期；创建之前的日子不算
    const habitRates = habits.map(h => {
      const hc = checkins.filter(c => c.habitId === h.id && c.date >= cutoff);
      const dueDays = Math.max(0, store.dueCountInRange(h, cutoff, today));
      // 统计窗口内「不应打卡但打了卡」的不同日期数（只算窗口内 + 仅该习惯）
      const offDates = new Set();
      hc.forEach(c => { if (c.date >= cutoff && !store.isDueDay(h, c.date)) offDates.add(c.date); });
      const possible = dueDays + offDates.size;
      const rate = possible > 0 ? Math.min(100, Math.round(hc.length / possible * 100)) : 0;
      return {
        id: h.id,
        name: h.name,
        iconClass: store.habitIconClass(h.icon),
        color: h.color,
        rate: rate,
        pct: rate + '%'
      };
    });

    // 全局近30天完成率：分母 = Σ(应打卡天数 + 非应打卡但已打卡天数)
    const winTotal = checkins.filter(c => c.date >= cutoff).length;
    let winPossible = 0;
    habits.forEach(h => {
      const hc = checkins.filter(c => c.habitId === h.id && c.date >= cutoff);
      const dueDays = Math.max(0, store.dueCountInRange(h, cutoff, today));
      const offDates = new Set();
      hc.forEach(c => { if (c.date >= cutoff && !store.isDueDay(h, c.date)) offDates.add(c.date); });
      winPossible += dueDays + offDates.size;
    });
    const thirtyRate = winPossible > 0 ? Math.min(100, Math.round(winTotal / winPossible * 100)) : 0;

    const insights = this._buildInsights(habits, checkins, habitRates, weekDays, weekRate, longestStreak, cutoff);
    const itemStats = this._buildItemStats(habits, checkins, cutoff);

    // 当前连胜（各习惯当前连胜的最大值）
    let totalStreak = 0;
    habits.forEach(h => { const s = store.calcStreak(h.id); if (s > totalStreak) totalStreak = s; });
    const weekAvg = (weekTotal / 7).toFixed(1).replace(/\.0$/, '');

    this.setData({
      loading: false,
      weekRate: thirtyRate + '%',
      longestStreak: longestStreak,
      totalCheckins: checkins.length,
      monthCheckins: monthCount,
      activeHabits: habits.length,
      winTotal: winTotal,
      totalStreak: totalStreak,
      weekTotal: weekTotal,
      weekAvg: weekAvg,
      weekDays: weekDays,
      habitRates: habitRates,
      insights: insights,
      itemStats: itemStats
    });
  },

  // 统计每个习惯下 plan.items 各项被勾选的次数（仅近30天）
  _buildItemStats(habits, checkins, cutoff) {
    const result = [];
    habits.forEach(h => {
      const items = (h.plan && Array.isArray(h.plan.items)) ? h.plan.items : [];
      if (items.length === 0) return;
      const counts = {};
      items.forEach(it => { counts[it.text] = 0; });
      let total = 0;
      checkins.forEach(c => {
        if (c.habitId !== h.id) return;
        if (cutoff && c.date < cutoff) return;
        if (Array.isArray(c.selectedItems)) {
          c.selectedItems.forEach(si => {
            if (counts.hasOwnProperty(si.text)) counts[si.text]++;
          });
          if (c.selectedItems.length > 0) total++;
        }
      });
      const itemsView = items.map(it => ({
        text: it.text,
        color: it.color || '#6366f1',
        count: counts[it.text] || 0
      })).sort((a, b) => b.count - a.count);
      if (total === 0) return;  // 没勾选记录的习惯不显示
      result.push({
        habitId: h.id,
        habitName: h.name,
        habitIconClass: store.habitIconClass(h.icon),
        habitColor: h.color || '#6366f1',
        items: itemsView,
        total: total
      });
    });
    return result;
  },

  _buildInsights(habits, checkins, habitRates, weekDays, weekRate, longestStreak, cutoff) {
    const list = [];
    if (!habits.length) {
      list.push({ hl: '', text: '还没有习惯，去首页添加一个开始打卡，看板才有数据可分析。' });
      return list;
    }

    // 1) 最稳 / 最需帮扶的习惯（近30天完成率）
    const sortedRates = habitRates.slice().sort((a, b) => b.rate - a.rate);
    const best = sortedRates[0];
    const worst = sortedRates[sortedRates.length - 1];
    if (best && best.rate >= 60) {
      const streak = store.calcStreak(habits.find(h => h.name === best.name).id);
      const streakStr = streak > 0 ? `连续 ${streak} 天没断过，` : '';
      list.push({ hl: best.name, text: `是你近 30 天最稳的习惯，${streakStr}完成率 ${best.pct}，这节奏别丢。` });
    }
    if (worst && sortedRates.length > 1 && worst.rate < 40 && worst.name !== (best && best.name)) {
      list.push({ hl: worst.name, text: `完成率只有 ${worst.pct}，可以把目标拆得再小一点，先把节奏稳住。` });
    }

    // 2) 工作日 vs 周末打卡对比（近30天全部数据：日均打卡量 = 该类日子总打卡数 ÷ 该类日子数）
    const winCheckins = cutoff ? checkins.filter(c => c.date >= cutoff) : checkins;
    // 统计近30天里真正经历过的「工作日天数」与「周末天数」（按日历，不是按有没有打卡）
    const todayStr = store.todayStr();
    let wdDayCnt = 0, weDayCnt = 0;
    {
      const d0 = new Date((cutoff || todayStr) + 'T00:00:00');
      const dEnd = new Date(todayStr + 'T00:00:00');
      while (d0 <= dEnd) {
        const w = d0.getDay();
        if (w === 0 || w === 6) weDayCnt++; else wdDayCnt++;
        d0.setDate(d0.getDate() + 1);
      }
    }
    let wdTotal = 0, weTotal = 0;
    winCheckins.forEach(c => {
      const w = new Date(c.date + 'T00:00:00').getDay();
      if (w === 0 || w === 6) weTotal++; else wdTotal++;
    });
    const weekdayAvg = wdDayCnt > 0 ? wdTotal / wdDayCnt : 0;
    const weekendAvg = weDayCnt > 0 ? weTotal / weDayCnt : 0;
    if (weekdayAvg > 0 || weekendAvg > 0) {
      if (weekendAvg > weekdayAvg * 1.3 && weekendAvg > 0) {
        list.push({ hl: '周末', text: '打卡比工作日多，工作日容易掉队，试着把动作放到早上或固定时段。' });
      } else if (weekdayAvg > weekendAvg * 1.3 && weekdayAvg > 0) {
        list.push({ hl: '工作日', text: '节奏稳，周末反而容易松懈，周末给自己留一个最低目标就够。' });
      }
    }

    // 3) 近30天整体表现
    if (list.length < 3) {
      if (weekRate >= 80) {
        list.push({ hl: '', text: `近 30 天完成率 ${weekRate}%，这节奏还在。` });
      } else if (weekRate >= 50) {
        list.push({ hl: '', text: `近 30 天完成率 ${weekRate}%，中规中矩，挑一个最想拿下的习惯今天先打上。` });
      } else if (weekRate > 0) {
        list.push({ hl: '', text: `近 30 天完成率只有 ${weekRate}%，别追求全打，把 1-2 个核心习惯做完就是胜利。` });
      } else {
        list.push({ hl: '', text: '近 30 天还没打卡记录，挑一个习惯，先打一次。' });
      }
    }

    // 4) 连胜提示
    if (list.length < 3 && longestStreak >= 7) {
      list.push({ hl: `${longestStreak} 天连胜`, text: '是你的历史最佳，别在今天断掉。' });
    }

    return list.slice(0, 3);
  },

  _buildWeek(checkins, habits) {
    const days = [];
    const dayNames = ['日','一','二','三','四','五','六'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const ds = d.getFullYear() + '-' +
        String(d.getMonth()+1).padStart(2,'0') + '-' +
        String(d.getDate()).padStart(2,'0');
      const count = checkins.filter(c => c.date === ds).length;
      const max = habits.length;
      days.push({
        label: dayNames[d.getDay()],
        count: count,
        pct: max > 0 ? Math.round(count / max * 100) : 0
      });
    }
    return days;
  },

  onTab(e) {
    const t = e.currentTarget.dataset.tab;
    if (t === this.data.active) return;
    wx.switchTab({ url: TAB_MAP[t] });
  },

  onHabitDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/habit-detail/habit-detail?id=' + id });
  },

  onTrendTap() {
    wx.switchTab({ url: '/pages/calendar/calendar' });
  },

  onGoCalendar() {
    wx.switchTab({ url: '/pages/calendar/calendar' });
  },

  onAskCoachPlan() {
    getApp().globalData.pendingPrompt = '帮我看看最近记录，并给我下一步计划';
    wx.switchTab({ url: '/pages/assistant/assistant' });
  }
});
