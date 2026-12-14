# habit 打卡数据导入：给生成数据的 AI 的说明书

> 配套文件：`habit-import-模板.json`（同目录）
> 把这份说明书和模板一起丢给任何 AI，让它按格式产出 JSON，然后粘进小程序导入。

---

## 一、先说最关键的三件事

### 1. 导入是整包覆盖，不是追加

`store.importData()` 会拿你给的 JSON **完全替换**现有数据。少写一个字段，对应内容就归零。

所以**正确做法是：先导出，再在导出的基础上改。**

```
小程序「我的」→ 导出数据（整包 JSON 已复制到剪贴板）
        ↓
粘贴给 AI，说「在保持现有数据的前提下，追加 XX 数据」
        ↓
拿到新 JSON，复制到手机剪贴板
        ↓
小程序「我的」→ 从剪贴板导入
```

**不要**直接给一份只含新数据的 JSON——那会把你现有的习惯、打卡全清空。

### 2. 同一习惯同一天只能有一条

`habitId + date` 是事实上的唯一键。重复会导致连续天数（streak）和完成率算错。

### 3. 日期必须真实

连续天数是按 `date` 逐日回溯算的，编日期会直接算歪。宁可数据稀疏，别为了让曲线好看硬凑。

---

## 二、顶层结构

```json
{
  "habits": [],
  "checkins": [],
  "chatHistory": [],
  "settings": {},
  "taskLogs": [],
  "aiPlans": [],
  "fitnessSeedVersion": 0,
  "version": 13
}
```

| 键 | 说明 |
| --- | --- |
| `habits` | 习惯定义 |
| `checkins` | 打卡记录（历史数据都放这里） |
| `chatHistory` | AI 教练对话，导入历史数据时**留空数组** |
| `settings` | 个人设置 + 健身档案 |
| `taskLogs` / `aiPlans` | 目前没有页面消费，保持 `[]` |
| `fitnessSeedVersion` / `version` | 照抄模板，别改 |

---

## 三、habits：习惯定义

```json
{
  "id": "h_strength",
  "name": "力量训练",
  "icon": "fitness",
  "color": "#6366f1",
  "frequency": "custom",
  "weekdays": [1, 3, 5],
  "reminder": "18:30",
  "plan": {
    "items": [
      { "text": "推日：胸/肩/三头", "color": "#6366f1" },
      { "text": "拉日：背/二头", "color": "#8b5cf6" }
    ]
  },
  "createdAt": "2026-06-17"
}
```

| 字段 | 类型 | 硬性要求 |
| --- | --- | --- |
| `id` | string | **全局唯一**。推荐 `h_xxx` 可读命名，不必学系统生成的 `id_xxx` |
| `name` | string | **最多 20 字**，超了编辑页保存会失败 |
| `icon` | string | 只能取这 16 个之一：`fitness` `book` `water` `stretch` `music` `pen` `moon` `apple` `run` `palette` `note` `pill` `leaf` `sun` `target` `heart` |
| `color` | string | 十六进制。建议从这套调色板里选：`#6366f1` `#8b5cf6` `#ec4899` `#f97316` `#f59e0b` `#10b981` `#14b8a6` `#0d9488` `#3b82f6` `#ef4444` `#84cc16` `#eab308` |
| `frequency` | string | 只有三个合法值：`daily`（每天）/ `weekdays`（工作日）/ `custom`（自定义星期） |
| `weekdays` | number[] | **只在 `custom` 时有效**，1–7，**1 = 周一，7 = 周日**。其余频率一律填 `[]` |
| `reminder` | string | `"HH:MM"` 24 小时制，不提醒填 `""` |
| `plan.items` | array | 打卡时可勾选的子项，每项 `{ text, color }`，`text` 必填。没有计划就填 `[]` |
| `createdAt` | string | `"YYYY-MM-DD"`，应当**不晚于**该习惯最早那条打卡的日期 |

> 没有"每两周""每月 N 次"这类频率。想表达「隔天练」，就用 `daily` + 实际打卡日期说话，别硬造字段。

---

## 四、checkins：打卡记录

```json
{
  "id": "c_s_20260617",
  "habitId": "h_strength",
  "date": "2026-06-17",
  "note": "拉日。高位下拉 27kg×12×4；坐姿划船 25kg×12×3；二头弯举 7.5kg×12×3。",
  "selectedItems": [
    { "text": "拉日：背/二头", "color": "#8b5cf6" }
  ],
  "createdAt": "2026-06-17T19:30:00+08:00"
}
```

| 字段 | 类型 | 硬性要求 |
| --- | --- | --- |
| `id` | string | 全局唯一。推荐 `c_<习惯缩写>_<日期>` 这种可读形式 |
| `habitId` | string | **必须**能在 `habits` 里找到，否则这条记录在任何页面都不显示 |
| `date` | string | `"YYYY-MM-DD"`。同 `habitId` 下不得重复 |
| `note` | string | 训练详情正文，日历和详情页会展示。**单条 500 字以内** |
| `selectedItems` | array | 勾选了哪些计划子项，`{ text, color }`。`text` **必须与该习惯 `plan.items[].text` 一字不差**，否则回填匹配不上。没有就填 `[]` |
| `createdAt` | string | ISO 时间，**必须带 `+08:00`**。写成 `Z` 结尾会差 8 小时，甚至串到前一天 |
| `isMakeup` | boolean | **历史数据不要写这个字段**（或写 `false`）。写 `true` 界面会打「补卡」标签 |

### 关于 note 的写法

这是数据里信息密度最高的地方，也是唯一能装下「重量 / 组数 / 次数 / 时长 / 体重 / 主观感受」的地方。建议格式贴近这个：

```
拉日。高位下拉 27kg×12×4；坐姿划船 25kg×12×3；二头弯举 7.5kg×12×3。
状态一般，重量没敢加。
```

- 动作用「名称 重量×次数×组数」，组数写在最后
- 称重类写「59.2kg 晨起空腹」
- 有氧写「爬坡 4°×速度4×20分钟」
- 正文别用 markdown（`**粗体**`、`- 列表`），小程序里不会渲染，只会显示成乱码字符

---

## 五、settings：设置与健身档案

```json
{
  "nickname": "圈圈",
  "avatar": "user",
  "wxNickname": "",
  "slogan": "",
  "aiTone": "normal",
  "fitnessProfile": "",
  "aiInputMode": "text",
  "reminderTimes": {}
}
```

| 字段 | 要求 |
| --- | --- |
| `nickname` | 100 字以内 |
| `avatar` | 保持导出值（`user` 表示默认头像） |
| `slogan` | 1000 字以内 |
| `aiTone` | 只能 `normal` / `mild` / `sassy`（毒舌） |
| `fitnessProfile` | **20000 字以内**，纯文本，AI 教练每次对话都会读它 |
| `aiInputMode` | `text` / `voice` |
| `reminderTimes` | **照抄导出值，不要自己造** |

### 体重、围度这类数据只能进 fitnessProfile

数据模型里**没有**体重、围度、BMR、饮食这些结构化字段。它们唯一的去处是 `fitnessProfile` 纯文本，供 AI 教练阅读。

建议按分节组织（纯文本，不要 markdown 表格）：

```
【基础信息】身高163cm / BMR约1300 kcal
【体重轨迹】2026-03-01 61.2kg；2026-05-31 59.4kg；2026-08-07 58.9kg（晨重，空腹）
【围度轨迹】2026-05-31 腰围68cm 大腿52cm
【训练安排】4练1休，推/拉/臀腿/上肢循环
【器械说明】插片式与加片式标重不可直接对比
【当前目标】体重到 57kg 并稳住
```

体重务必标注是晨重还是随机时间点的测量值——两者混在一起，AI 得出的结论会偏。

---

## 六、体积与分块

微信云函数 event 参数上限 **1MB**，整包建议压在 **800KB 以内**。

超过一次粘不完怎么办？小程序支持分块粘贴：每块开头加一行头

```
HABIT 1/3
{"habits":[...]

（这是第 1 块，末尾在 JSON 中途断开，没问题）
```

```
HABIT 2/3
...继续的上半截

```

```
HABIT 3/3
...剩余部分}
```

依次粘、依次点「导入」，粘完最后一块自动合并。粘第 1 块会清掉上次没粘完的残留。

---

## 七、给 AI 的输出要求（把这段原样告诉它）

> - 输出一个 `habit-import.json`，UTF-8，**不带 BOM**，顶层是对象不是数组
> - 不要注释、不要尾随逗号、不要单引号——小程序端是严格 `JSON.parse`，错一个字符就报「不是合法 JSON」并终止
> - 不要用 markdown 代码块包裹，直接给纯 JSON 内容，方便整段复制
> - 生成后自查四件事：
>   1. 所有 `checkins[].habitId` 都能在 `habits[].id` 里找到
>   2. 同一 `habitId` 下 `date` 无重复
>   3. 所有 `checkins[].createdAt` 都以 `+08:00` 结尾
>   4. 所有 `selectedItems[].text` 都能在对应习惯的 `plan.items[].text` 里一字不差地找到

---

## 八、导入后必做的验证

导入成功后，去这几个地方对一眼：

| 检查点 | 期望 |
| --- | --- |
| 首页习惯卡片 | 有打卡习惯显示连续天数，没有则显示「今日未打卡」 |
| 日历页 | 历史日期上有对应的打卡标记，点开能看备注正文 |
| 提醒 | toast 会显示「已注册 N 个提醒」，说明带 `reminder` 的习惯已写进云端 reminders 集合 |
| 我的 → 导出数据 | 导出的 JSON 里 `checkins` 条数与你的输入一致 |

导入是**不可撤销**的，覆盖前小程序会弹窗确认并显示「习惯 X 个，打卡 Y 条」，先对一下这两个数字再点确认。

---

## 附：模板里有什么

`habit-import-模板.json` 是一份可直接导入的最小可用样例：

- 4 个习惯：力量训练（custom 一三五）/ 有氧与核心（weekdays）/ 晨间称重（daily）/ 训练后拉伸（weekdays）
- 5 条打卡，覆盖了「有 selectedItems」「无 selectedItems」「带提醒」「不带提醒」几种组合
- settings 为空白默认值

直接拿它验证格式能不能通，再让 AI 往里填真实数据。
