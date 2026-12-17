// 定时扫描 reminders 集合，到点了给用户发订阅消息
// 微信云函数定时触发器每分钟触发一次
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const wxapi = require('./wxapi.js');

const TEMPLATE_ID = (process.env.REMINDER_TEMPLATE_ID || '').trim();
const MINI_PROGRAM_STATE = process.env.MINI_PROGRAM_STATE || 'formal'; // formal / trial / developer
const QUOTA_CHANNEL = 'reminder'; // 额度按模板独立成池，见 subscribe_quota.totals

function pad2(n) { return String(n).padStart(2, '0'); }

function beijingNow() {
  return new Date(Date.now() + 8 * 3600 * 1000);
}

function nowHM() {
  const now = beijingNow();
  return pad2(now.getUTCHours()) + ':' + pad2(now.getUTCMinutes());
}

function todayWeekday() {
  const now = beijingNow();
  const d = now.getUTCDay(); // 0-6, 0=Sunday
  return d === 0 ? 7 : d;
}

function todayStr() {
  const now = beijingNow();
  return now.getUTCFullYear() + '-' + pad2(now.getUTCMonth() + 1) + '-' + pad2(now.getUTCDate());
}

// 计算连胜天数：从今天往前数连续打卡天数（今天没打卡就从昨天开始）
function calcStreak(checkins, habitId) {
  if (!checkins || checkins.length === 0) return 0;
  const dates = new Set(
    checkins.filter(c => c.habitId === habitId).map(c => c.date)
  );
  const today = todayStr();
  let streak = 0;
  const d = new Date(today);
  // 如果今天没打，从昨天开始算连胜
  if (!dates.has(today)) d.setDate(d.getDate() - 1);
  while (dates.has(d.toISOString().slice(0, 10))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

async function getUserData(db, openid) {
  try {
    const res = await db.collection('users_data').doc(openid).get();
    return res.data || {};
  } catch (e) {
    return {};
  }
}

// 同一用户可能有多条到点提醒，缓存一次读取避免重复查库
async function loadTotals(db, cache, openid) {
  if (cache.has(openid)) return cache.get(openid);
  let totals = {};
  try {
    const res = await db.collection('subscribe_quota').doc(openid).get();
    totals = (res.data && res.data.totals) || {};
  } catch (e) {}
  cache.set(openid, totals);
  return totals;
}

async function setQuota(db, cache, openid, value) {
  const totals = await loadTotals(db, cache, openid);
  totals[QUOTA_CHANNEL] = Math.max(0, value);
  cache.set(openid, totals);
  try {
    await db.collection('subscribe_quota').doc(openid).update({
      data: { totals: totals, updatedAt: Date.now() }
    });
  } catch (e) {}
}

exports.main = async () => {
  if (!TEMPLATE_ID) {
    console.error('缺少 REMINDER_TEMPLATE_ID 环境变量');
    return { ok: false, error: 'missing template id' };
  }

  const db = cloud.database();
  const col = db.collection('reminders');

  const hm = nowHM();
  const weekday = todayWeekday();
  const today = todayStr();

  const res = await col
    .where({ time: hm })
    .limit(500)
    .get();

  const items = res.data || [];
  const results = [];
  const quotaCache = new Map();

  for (const item of items) {
    // custom 频率需匹配周几
    if (item.frequency === 'custom') {
      const wds = item.weekdays || [];
      if (wds.length > 0 && !wds.includes(weekday)) continue;
    }
    // weekdays 频率 = 周一至周五；周末不推
    if (item.frequency === 'weekdays' && weekday > 5) continue;
    // 今天已经推过就跳过
    if (item.lastPushedDate === today) continue;

    const totals = await loadTotals(db, quotaCache, item._openid);
    const left = totals[QUOTA_CHANNEL] || 0;
    if (left <= 0) {
      results.push({ id: item._id, skipped: 'no_quota' });
      continue;
    }

    // 拉用户数据算 streak，同时判断今天是否已经打卡
    const userData = await getUserData(db, item._openid);
    const checkins = Array.isArray(userData.checkins) ? userData.checkins : [];
    const alreadyToday = checkins.some(c => c.habitId === item.habitId && c.date === today);
    if (alreadyToday) {
      // 今天已经打卡了，不用再提醒
      await col.doc(item._id).update({
        data: { lastPushedDate: today, lastSkippedReason: 'already_checked' }
      });
      results.push({ id: item._id, skipped: 'already_checked' });
      continue;
    }
    const streak = calcStreak(checkins, item.habitId);

    try {
      // 双路径：配了 WX_APPID/WX_SECRET 时走 HTTPS 直连（绕开云调用 -501001 故障），
      // 否则回退 cloud.openapi 云调用
      if (wxapi.directConfigured()) {
        await wxapi.sendSubscribeMessage({
          touser: item._openid,
          template_id: TEMPLATE_ID,
          page: 'pages/index/index',
          miniprogram_state: MINI_PROGRAM_STATE,
          lang: 'zh_CN',
          data: {
            thing1: { value: (item.habitName || '习惯').slice(0, 20) },
            time7: { value: item.time },
            number11: { value: streak },
            thing3: { value: streak > 0 ? `连胜${streak}天，别断啦` : '开个头，今天就打卡' }
          }
        });
      } else {
        await cloud.openapi.subscribeMessage.send({
          touser: item._openid,
          templateId: TEMPLATE_ID,
          page: 'pages/index/index',
          miniprogramState: MINI_PROGRAM_STATE,
          data: {
            thing1: { value: (item.habitName || '习惯').slice(0, 20) },
            time7: { value: item.time },
            number11: { value: streak },
            thing3: { value: streak > 0 ? `连胜${streak}天，别断啦` : '开个头，今天就打卡' }
          }
        });
      }
      await setQuota(db, quotaCache, item._openid, left - 1);
      await col.doc(item._id).update({
        data: { lastPushedDate: today, lastPushedAt: Date.now() }
      });
      results.push({ id: item._id, ok: true, streak });
    } catch (err) {
      const code = err && (err.errCode || err.errcode || err.code);
      const msg = String((err && (err.errMsg || err.message)) || code || 'unknown');
      console.error('push fail', item._id, code, msg);
      // 43101 = 用户未订阅或额度已耗尽：记账值已经失真，清零，否则每天都会被重新扫到
      if (code === 43101) await setQuota(db, quotaCache, item._openid, 0);
      // 失败不写 lastPushedDate：瞬时错误（如 invalid access_token）下一分钟自动重试；
      // 只留 lastFailedErr 供排查。若失败也写 lastPushedDate，一次抖动就烧掉当天全部重试。
      try {
        await col.doc(item._id).update({
          data: { lastFailedAt: Date.now(), lastFailedErr: msg.slice(0, 200) }
        });
      } catch (e) {}
      results.push({ id: item._id, ok: false, err: msg });
    }
  }

  return { ok: true, count: results.length, results };
};
