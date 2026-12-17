/**
 * habit 小程序离线审计运行时：mock wx / Page / App / Component，
 * 在 Node 里真实执行 pages/**‌.js 与 utils/*.js，验证数据流逻辑（不验证渲染像素）。
 * 用法：node habit-audit/run.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.HABIT_ROOT || 'D:/软件/cursor/任务文件/habit-miniprogram';

// ---------- 存储 ----------
const storage = new Map();
let modalQueue = [];
let toasts = [];
let clipboard = '';
let navigations = [];
let cloudCalls = [];
let cloudFail = null;

function resetEnv() {
  storage.clear();
  modalQueue = [];
  toasts = [];
  clipboard = '';
  navigations = [];
  cloudCalls = [];
  cloudFail = null;
}

global.wx = {
  getStorageSync: (k) => (storage.has(k) ? storage.get(k) : ''),
  setStorageSync: (k, v) => { storage.set(k, v); },
  removeStorageSync: (k) => { storage.delete(k); },
  setStorage: (o) => { storage.set(o.key, o.data); o.success && o.success(); },
  getStorage: (o) => { o.success && o.success({ data: storage.get(o.key) }); },
  showToast: (o) => { toasts.push(o.title); },
  showModal: (o) => {
    // 弹窗由测试手动消费；默认不自动确认
    modalQueue.push(o);
    if (o.success && o.autoConfirm !== undefined) {
      o.success({ confirm: !!o.autoConfirm, cancel: !o.autoConfirm, content: o.autoConfirmContent || '' });
    }
  },
  showLoading: () => {},
  hideLoading: () => {},
  getClipboardData: (o) => { o.success && o.success({ data: clipboard }); },
  setClipboardData: (o) => { clipboard = o.data; o.success && o.success(); },
  navigateTo: (o) => navigations.push({ type: 'navigateTo', url: o.url }),
  switchTab: (o) => navigations.push({ type: 'switchTab', url: o.url }),
  navigateBack: (o) => navigations.push({ type: 'navigateBack' }),
  reLaunch: (o) => { navigations = [{ type: 'reLaunch', url: o.url }]; },
  showActionSheet: (o) => { o.success && o.success({ tapIndex: 0 }); },
  getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375 }),
  getAccountInfoSync: () => ({ miniProgram: { version: '1.1.4', envVersion: 'trial' } }),
  getSetting: (o) => { o.success && o.success({ subscriptionsSetting: { mainSwitch: false } }); },
  requestSubscribeMessage: (o) => { o.success && o.success({}); },
  chooseMessageFile: (o) => { navigations.push({ type: 'chooseMessageFile' }); },
  chooseMedia: (o) => { navigations.push({ type: 'chooseMedia' }); },
  vibrateShort: () => {},
  createSelectorQuery: () => ({ in() { return this; }, select() { return this; }, boundingClientRect() { return this; }, exec() {} }),
  cloud: {
    init: () => {},
    callFunction: (p) => {
      cloudCalls.push({ name: p.name, data: p.data });
      if (cloudFail) return p.fail && p.fail({ errMsg: 'mock cloud fail' });
      // 模拟云函数：getData/putData/getChat/saveChat/saveReminder/chat
      if (p.name === 'getData') return p.success && p.success({ result: { ok: true, data: { habits: [], checkins: [], settings: {} } } });
      if (p.name === 'putData') return p.success && p.success({ result: { ok: true } });
      if (p.name === 'getChat') return p.success && p.success({ result: { ok: true, messages: [] } });
      if (p.name === 'saveChat') return p.success && p.success({ result: { ok: true } });
      if (p.name === 'saveReminder') return p.success && p.success({ result: { ok: true } });
      if (p.name === 'chat') return p.success && p.success({ result: { reply: 'mock', action: null } });
      if (p.name === 'subscribeQuota') return p.success && p.success({ result: { ok: true, totals: {} } });
      return p.success && p.success({ result: { ok: true } });
    },
    uploadFile: (o) => o.success && o.success({ fileID: 'cloud://mock' }),
    deleteFile: () => {}
  }
};

// ---------- Page / App / Component 捕获 ----------
global.Page = function (opts) {
  global.Page.__last = opts;
  global.__pageTypes.push(opts);
};
global.__pageTypes = [];
global.Component = function (opts) { global.__componentTypes = opts; };
global.getApp = () => global.__appInstance;

function setDataAssign(obj, patch) {
  Object.assign(obj.data, patch || {});
}

function makeApp() {
  global.__appInstance = null;
  const appPath = path.join(ROOT, 'app.js');
  const appSrc = fs.readFileSync(appPath, 'utf8');
  // 拦截 App 注册
  const prevApp = global.App;
  global.App = function (opts) {
    global.__appInstance = Object.assign({}, opts);
  };
  const prevPage = global.Page;
  global.Page = function () {};
  // 重新加载 app.js（清除缓存）
  delete require.cache[appPath];
  require(appPath);
  global.App = prevApp;
  global.Page = prevPage;
  return global.__appInstance;
}

function loadPage(relPath) {
  const full = path.join(ROOT, relPath);
  delete require.cache[full];
  global.Page = function (opts) { global.__lastPage = opts; };
  require(full);
  const opts = global.__lastPage;
  // 构造 page 实例
  const inst = Object.assign({}, opts);
  inst.data = JSON.parse(JSON.stringify(opts.data || {}));
  inst.setData = function (patch, cb) {
    Object.assign(this.data, patch || {});
    if (cb) cb();
  };
  return inst;
}

const api = { resetEnv, makeApp, loadPage, storage, getToasts: () => toasts, getModals: () => modalQueue, getNavs: () => navigations, getCloudCalls: () => cloudCalls, setClipboard: (s) => { clipboard = s; } };
Object.defineProperty(api, "toasts", { get: () => toasts });
Object.defineProperty(api, "modalQueue", { get: () => modalQueue });
Object.defineProperty(api, "navigations", { get: () => navigations });
Object.defineProperty(api, "cloudCalls", { get: () => cloudCalls });
module.exports = api;
