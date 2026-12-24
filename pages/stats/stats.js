const { TAB_MAP } = require('../../utils/constants.js');
const store = require('../../utils/store.js');
const api = require('../../utils/api.js');

// 显示版本号：正式版返回真实版本号（如 1.1.3）；开发/体验版 version 为空串，
// 用 envVersion 兜底标识，避免再出现"线上跑的到底是哪版"无法分辨的问题。
function resolveAppVersion() {
  try {
    const mp = (wx.getAccountInfoSync() || {}).miniProgram || {};
    if (mp.version) return 'v' + mp.version;
    if (mp.envVersion === 'trial') return '体验版';
    if (mp.envVersion === 'develop') return '开发版';
    return 'dev';
  } catch (e) {
    return 'dev';
  }
}
const APP_VERSION = resolveAppVersion();

Page({
  data: {
    statusH: '44px',
    active: 'stats',
    loading: true,
    nickname: '',
    slogan: '',
    avatar: 'user',
    avatarIsImage: false,
    tone: 'normal',
    habits: [],
    // 编辑资料弹窗
    editVisible: false,
    editNickname: '',
    editSlogan: '',
    editAvatar: 'user',
    editAvatarIsImage: false,
    accountName: '',
    accountOpenid: '',
    appVersion: APP_VERSION
  },

  onLoad() {
    const sys = wx.getWindowInfo();
    this.setData({ statusH: (sys.statusBarHeight || 44) + 'px' });
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4 });
    }
    this._refreshData();
  },

  _refreshData() {
    if (!getApp().globalData.ready) return;
    const settings = store.getSettings();
    const habits = store.getHabits().map(h => ({
      ...h,
      iconEmoji: store.habitEmoji(h.icon),
      iconClass: store.habitIconClass(h.icon),
      streak: store.calcStreak(h.id),
      freqText: this._fmtFreq(h)
    }));
    const avatar = settings.avatar || 'user';
    const avatarIsImage = typeof avatar === 'string' && (avatar.indexOf('cloud://') === 0 || avatar.indexOf('http') === 0);
    this.setData({
      loading: false,
      nickname: settings.nickname || '习惯达人',
      slogan: settings.slogan || '坚持就是胜利',
      avatar: avatar,
      avatarIsImage: avatarIsImage,
      tone: settings.aiTone || 'normal',
      habits: habits
    });
  },

  _fmtFreq(h) {
    if (h.frequency === 'weekdays') return '工作日';
    if (h.frequency === 'custom' && h.weekdays && h.weekdays.length) return '每周' + h.weekdays.length + '天';
    return '每天';
  },

  onTone(e) {
    const tone = e.currentTarget.dataset.tone;
    this.setData({ tone });
    store.updateSettings({ aiTone: tone }).catch(() => {
      wx.showToast({ title: '保存失败', icon: 'none' });
    });
  },

  onEditHabit(e) {
    const habitId = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/habit-edit/habit-edit?id=' + habitId });
  },

  onDeleteHabit(e) {
    const habitId = e.currentTarget.dataset.id;
    wx.showModal({
      title: '确认删除',
      content: '删除后无法恢复，包括该习惯的所有打卡记录。',
      confirmColor: '#ef4444',
      success: (res) => {
        if (res.confirm) {
          store.deleteHabit(habitId).then(() => {
            wx.showToast({ title: '已删除', icon: 'success' });
            this._refreshData();
          }).catch(() => {
            wx.showToast({ title: '删除失败', icon: 'none' });
          });
        }
      }
    });
  },

  onExportData() {
    const data = store.getData();
    const json = JSON.stringify(data, null, 2);
    wx.setClipboardData({
      data: json,
      success: () => {
        wx.showModal({
          title: '数据已复制',
          content: '完整数据 JSON 已复制到剪贴板，你可以粘贴到备忘录 / 邮件里保存。共 ' + json.length + ' 字节。',
          showCancel: false,
          confirmText: '好的'
        });
      },
      fail: () => wx.showToast({ title: '复制失败', icon: 'none' })
    });
  },

  onImportData() {
    wx.showActionSheet({
      itemList: ['从聊天文件导入', '从剪贴板导入', '分块粘贴（HABIT i/n）'],
      success: (res) => {
        if (res.tapIndex === 0) this._importFromFile();
        else if (res.tapIndex === 1) this._importFromClipboard();
        else this._importFromClipboard();
      },
      fail: () => {}
    });
  },

  // 从微信聊天文件里选一个 .json 导入（微信「文件传输助手」发过来即可）
  _importFromFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file || !file.path) {
          wx.showToast({ title: '未选择文件', icon: 'none' });
          return;
        }
        wx.showLoading({ title: '读取中...', mask: true });
        wx.getFileSystemManager().readFile({
          filePath: file.path,
          encoding: 'utf8',
          success: (r) => {
            wx.hideLoading();
            // 去掉 BOM（部分编辑器/Windows 记事本会带）
            let text = String(r.data || '').replace(/^\uFEFF/, '').trim();
            if (!text) {
              wx.showToast({ title: '文件内容为空', icon: 'none' });
              return;
            }
            // 兼容有人把 "HABIT i/n" 头也存进文件的情况：单个文件只认 JSON 本体
            const head = /^HABIT\s+\d+\s*\/\s*\d+\r?\n/.exec(text);
            if (head) text = text.slice(head[0].length);
            this._confirmAndImport(text);
          },
          fail: (err) => {
            wx.hideLoading();
            console.error('readFile fail:', err);
            wx.showModal({
              title: '读取文件失败',
              content: (err && err.errMsg) || '请确认选的是 .json 文件，或改用剪贴板导入。',
              showCancel: false
            });
          }
        });
      },
      fail: (err) => {
        if (err && err.errMsg && err.errMsg.indexOf('cancel') !== -1) return;
        console.error('chooseMessageFile fail:', err);
        const em = (err && err.errMsg) || '';
        // 隐私声明缺失：mp 后台「设置 → 服务内容声明 → 用户隐私保护指引」需要勾上
        // 「选中的文件」这一条（wx.chooseMessageFile 对应），审核通过才放行。
        if (em.indexOf('api scope is not declared') !== -1) {
          wx.showModal({
            title: '还没开通「选聊天文件」权限',
            content: '小程序管理后台的隐私指引里还没声明「选中的文件」这一项。\n\n处理办法：登录 mp.weixin.qq.com → 设置 → 服务内容声明 → 用户隐私保护指引 → 更新，勾上「选中的文件」并说明用途（导入打卡数据），审核通过后再试。\n\n现在可以先走「分块粘贴」或「从剪贴板导入」。',
            showCancel: false,
            confirmText: '知道了'
          });
          return;
        }
        wx.showModal({
          title: '选择文件失败',
          content: em || '可以先在「文件传输助手」给自己发一份 .json 文件，再回来选它。',
          showCancel: false
        });
      }
    });
  },

  _importFromClipboard() {
    wx.getClipboardData({
      success: (r) => {
        const text = (r.data || '').trim();
        if (!text) {
          wx.showToast({ title: '剪贴板为空', icon: 'none' });
          return;
        }
        // 大数据包在手机上一次粘不完，支持带 "HABIT i/n" 头的分块粘贴
        const head = /^HABIT\s+(\d+)\s*\/\s*(\d+)\r?\n/.exec(text);
        if (head) {
          this._collectImportChunk(Number(head[1]), Number(head[2]), text.slice(head[0].length));
          return;
        }
        this._confirmAndImport(text);
      },
      fail: (err) => {
        // 诊断：把真实错误透出来，便于区分"系统拒绝读取"和"剪贴板为空"等场景
        console.error('getClipboardData fail:', err);
        const msg = (err && err.errMsg) ? err.errMsg.replace('getClipboardData:fail ', '') : '';
        wx.showModal({
          title: '读取剪贴板失败',
          content: msg || '未知原因。请确认：1) 已先在微信内复制文本 2) 系统设置里微信有粘贴权限',
          showCancel: false
        });
      }
    });
  },

  _collectImportChunk(index, total, body) {
    const KEY = 'habit_import_chunks';
    let buf = null;
    try { buf = wx.getStorageSync(KEY) || null; } catch (e) {}
    // 粘第 1 块视为重新开始，避免上一次没粘完的残留混进来
    if (index === 1 || !buf || buf.total !== total) buf = { total: total, parts: {} };
    buf.parts[index] = body;
    try { wx.setStorageSync(KEY, buf); } catch (e) {}

    const missing = [];
    for (let i = 1; i <= total; i++) {
      if (typeof buf.parts[i] !== 'string') missing.push(i);
    }
    if (missing.length) {
      wx.showModal({
        title: '已收到第 ' + index + ' / ' + total + ' 块',
        content: '还缺第 ' + missing.join('、') + ' 块。复制下一块后再点一次导入。',
        showCancel: false,
        confirmText: '继续'
      });
      return;
    }

    let joined = '';
    for (let i = 1; i <= total; i++) joined += buf.parts[i];
    try { wx.removeStorageSync(KEY); } catch (e) {}
    this._confirmAndImport(joined.trim());
  },

  _confirmAndImport(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) {
      wx.showModal({
        title: '不是合法 JSON',
        content: '共 ' + text.length + ' 字符。若是分块粘贴，请确认每块都完整、顺序没错，然后从第 1 块重新粘一次。',
        showCancel: false
      });
      return;
    }
    const summary = '习惯 ' + ((parsed.habits || []).length) +
      ' 个，打卡 ' + ((parsed.checkins || []).length) + ' 条。';
    wx.showModal({
      title: '确认导入',
      content: summary + '将覆盖当前数据，此操作不可撤销。',
      confirmText: '导入',
      confirmColor: '#6366f1',
      success: (res) => {
        if (!res.confirm) return;
        wx.showLoading({ title: '导入中...', mask: true });
        store.importData(parsed).then(() => {
          wx.hideLoading();
          // 补注册提醒：导入只写习惯数据，reminders 集合需要 saveReminder 单独注册，
          // 否则导入的习惯界面显示有提醒、云端到点却不推。逐个错开 300ms 避免并发冲击。
          const withReminder = (parsed.habits || []).filter(h => h.reminder);
          withReminder.forEach((h, i) => {
            setTimeout(() => {
              store.saveReminderConfig({
                id: h.id,
                name: h.name,
                reminder: h.reminder,
                frequency: h.frequency || 'daily',
                weekdays: h.weekdays || []
              }).catch((e) => console.warn('import register reminder fail', h.id, e));
            }, i * 300);
          });
          wx.showToast({
            title: withReminder.length ? `导入成功，已注册${withReminder.length}个提醒` : '导入成功',
            icon: 'none'
          });
          this._refreshData();
        }).catch((err) => {
          wx.hideLoading();
          wx.showToast({ title: err.message || '导入失败', icon: 'none' });
        });
      }
    });
  },

  onClearData() {
    wx.showModal({
      title: '清除所有数据',
      content: '将清空全部习惯、打卡记录、教练对话，此操作不可撤销。建议先导出数据备份。',
      confirmText: '清空',
      confirmColor: '#ef4444',
      success: (res) => {
        if (!res.confirm) return;
        wx.showModal({
          title: '再次确认',
          content: '真的要清除所有数据吗？这一步之后无法找回。',
          confirmText: '我确定',
          confirmColor: '#ef4444',
          success: (res2) => {
            if (!res2.confirm) return;
            wx.showLoading({ title: '清除中...', mask: true });
            store.resetData().then(() => {
              wx.hideLoading();
              wx.showToast({ title: '已清除', icon: 'success' });
              this._refreshData();
            }).catch((err) => {
              wx.hideLoading();
              wx.showToast({ title: err.message || '清除失败', icon: 'none' });
            });
          }
        });
      }
    });
  },

  onPrivacy() {
    wx.navigateTo({ url: '/pages/privacy/privacy' });
  },

  onAbout() {
    wx.showModal({
      title: '关于 habit ' + APP_VERSION,
      content: '一款让你把好习惯坚持下来的小程序。数据保存在微信云端，可通过导出导入迁移。',
      showCancel: false,
      confirmText: '好的'
    });
  },

  onTab(e) {
    const t = e.currentTarget.dataset.tab;
    if (t === this.data.active) return;
    wx.switchTab({ url: TAB_MAP[t] });
  },

  // ===== 编辑资料弹窗 =====
  openEditProfile() {
    const settings = store.getSettings();
    const openid = getApp().globalData.openid || '';
    const accountOpenid = openid ? openid.slice(0, 8) + '…' : '';
    const accountName = settings.wxNickname || settings.nickname || '微信用户';
    const avatar = settings.avatar || 'user';
    const avatarIsImage = typeof avatar === 'string' && (avatar.indexOf('cloud://') === 0 || avatar.indexOf('http') === 0);
    this.setData({
      editVisible: true,
      editNickname: settings.nickname || '',
      editSlogan: settings.slogan || '',
      editAvatar: avatar,
      editAvatarIsImage: avatarIsImage,
      accountName: accountName,
      accountOpenid: accountOpenid
    });
  },

  closeEditProfile() {
    this.setData({ editVisible: false });
  },

  _noopTap() {},

  onEditNickname(e) {
    this.setData({ editNickname: e.detail.value });
  },

  onEditSlogan(e) {
    this.setData({ editSlogan: e.detail.value });
  },

  onChooseAvatar() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const filePath = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!filePath) return;
        wx.getFileSystemManager().readFile({
          filePath: filePath,
          encoding: 'base64',
          success: (fr) => this._doAvatarUpload(filePath, fr.data, res.tempFiles[0].size),
          fail: (err) => {
            console.error('read avatar file fail:', err);
            wx.showToast({ title: '读取图片失败', icon: 'none' });
          }
        });
      },
      fail: (err) => {
        if (err && err.errMsg && err.errMsg.indexOf('cancel') === -1) {
          console.error('chooseMedia fail:', err);
          // 透出真实错误：隐私声明缺失时报 "api scope is not declared in the privacy agreement"
          const msg = (err.errMsg || '').replace('chooseMedia:fail ', '');
          wx.showModal({
            title: '选择图片失败',
            content: msg || '未知原因',
            showCancel: false
          });
        }
      }
    });
  },

  _doAvatarUpload(filePath, base64, size) {
    if (size > 1024 * 1024) {
      wx.showToast({ title: '图片不能超过 1MB，请压缩后再试', icon: 'none', duration: 2500 });
      return;
    }
    wx.showLoading({ title: '上传中...', mask: true });
    wx.cloud.callFunction({
      name: 'security',
      data: { action: 'checkImage', imageBase64: base64 }
    }).then((r) => {
      const res = (r && r.result) || {};
      if (res.ok && res.pass === false) {
        wx.hideLoading();
        wx.showToast({ title: '图片不合适，请换一张', icon: 'none', duration: 2500 });
        return;
      }
      if (!res.ok) console.error('imgSecCheck service error:', res.error);
      this._uploadAvatar(filePath);
    }).catch((err) => {
      wx.hideLoading();
      console.error('security checkImage fail:', err);
      this._uploadAvatar(filePath);
    });
  },

  _uploadAvatar(filePath) {
    const openid = getApp().globalData.openid || 'anon';
    const cloudPath = 'avatars/' + openid + '_' + Date.now() + '.jpg';
    const oldAvatar = this.data.editAvatar;
    wx.cloud.uploadFile({
      cloudPath: cloudPath,
      filePath: filePath,
      success: (up) => {
        wx.hideLoading();
        const fileID = up.fileID;
        this.setData({ editAvatar: fileID, editAvatarIsImage: true });
        wx.showToast({ title: '头像已更新', icon: 'success' });
        if (oldAvatar && typeof oldAvatar === 'string' && oldAvatar.indexOf('cloud://') === 0) {
          try { wx.cloud.deleteFile({ fileList: [oldAvatar] }); } catch (e) {}
        }
      },
      fail: (err) => {
        wx.hideLoading();
        console.error('avatar upload fail:', err);
        wx.showToast({ title: '上传失败：' + (err.errMsg || '未知错误'), icon: 'none', duration: 2500 });
      }
    });
  },

  saveProfile() {
    const { editNickname, editSlogan, editAvatar } = this.data;
    const updates = {
      nickname: editNickname.trim(),
      slogan: editSlogan.trim(),
      avatar: editAvatar
    };
    store.updateSettings(updates).then(() => {
      wx.showToast({ title: '已保存', icon: 'success' });
      this.setData({ editVisible: false });
      this._refreshData();
    }).catch(() => {
      wx.showToast({ title: '保存失败', icon: 'none' });
    });
  }
});
