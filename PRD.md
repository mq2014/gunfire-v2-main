# 枪林弹雨 V2（3D 版）产品需求文档（PRD）

| 项目 | 内容 |
| --- | --- |
| 产品名称 | 枪林弹雨 V2（3D 版 / Gunfire V2 3D） |
| 文档版本 | v2.1-hq-loot |
| 文档日期 | 2026-12-13 |
| 对应代码提交 | `58cfda4 feat: 删除 2D 版本，全模式统一越肩 3D（地图/商店/仓库/好友保留）` |
| 当前状态 | 已上线可玩（GitHub Pages 为最新版本；官网与 WorkBuddy 分享版为独立部署，需单独同步） |
| 在线地址 | https://mq2014.github.io/gunfire-v2-main/index.html?v=20261213full3d |
| 技术基线 | 原生 HTML/CSS/JS（无框架）+ Three.js r149（本地 `vendor/three.min.js`）+ Canvas 2D HUD + Cloudflare Pages Functions + D1(SQLite) + Web Crypto API |
| 文档性质 | 现状基线型 PRD：以当前已实现版本为准，逐条给出规则、数值与可测验收标准；未实现事项统一放在第 10 章，不混入需求描述 |

## 修订记录

| 版本 | 日期 | 主要变更 |
| --- | --- | --- |
| v1.x | 2026-09-06 ~ 2026-10-11 | 纯前端玩法原型 → 账号体系 / D1 数据库 / 好友与决斗后端 / 竞技场与军械库 / 封禁与统计后台 |
| v1.5 | 迭代期 | 引入 Three.js，新增越肩 TPS 战场、9 把枪模型、配件系统、三段部位伤害、复活桩、补给包 |
| v2.0-full3d | 2026-12-13 | 删除 2D 横版版本与 `battle3d.js`，全部战斗入口统一进 `TPS3D`；地图数据、选关界面、商城、仓库、背包、好友、登录、枪箱保留 |
| v2.1-hq-loot | 2026-12-20 | 2× 高画质超采样、出击护甲 / 武器背包选择、补给点 50/50 与空格开物资箱、F/G 消耗品 |

---

## 1. 产品概述

### 1.1 一句话定义

一款**免安装、打开浏览器即玩**的网页越肩第三人称战术射击游戏：以写实港口为战场，围绕「出击配装 → 改枪 → 击杀 → 补给 → 摧毁复活桩」形成单局循环，外围由账号、商城、仓库、好友、1V1 邀请与统计后台构成轻量联网产品。

### 1.2 本版本目标

1. **单一战斗引擎**：彻底移除 2D 横版渲染与玩法状态机，只保留 `tps3d.js` 一套越肩 3D 战场，消除双引擎并存带来的行为不一致与维护成本。
2. **保留既有资产**：地图数据（18 关 + 10 阶跑酷）、选关界面、商城、仓库、背包、枪箱改枪台、好友、登录、1V1 房间、后端接口全部保留。
3. **强化战术深度**：最多 2 把枪的出击配装、7 改枪位 / 43 配件 / 10 属性、ADS 提速与高倍镜加速、腰射三档散布、三段部位伤害、3 座可摧毁复活桩。
4. **可持续验证**：提供 `TPS3D._debug` 与 headless CDP 回归脚本，使核心规则可自动化验收。

### 1.3 目标用户与场景

| 用户 | 场景 | 核心诉求 |
| --- | --- | --- |
| 休闲试玩者 | 打开链接 → 游客试玩 → 直接开战 | 零门槛、无需注册、几秒内进入战斗 |
| 战术射击爱好者 | 大厅配装 / 改枪台 → 选关选难度 → 长时间对局 | 配件收益、开镜手感、掩体与探头、爆头反馈、复活桩压制策略 |
| 作品评审 / 开发维护者 | 查看在线版与仓库、跑回归脚本、检查后台统计 | 功能完整度、代码可读性、可验证性、文档与实现一致 |

### 1.4 产品边界

**本版本包含**：单机 3D 战斗、出击配装、改枪台、商城 / 仓库 / 背包、账号与游客试玩、好友与黑名单、在线状态、1V1 邀请与房间（D1 轮询同步）、统计与封禁后台、操作说明。

**本版本不包含**：
- 任何 2D 横版战斗模式或 2D 回退路径（已删除，且 `file://` 打开失败时不会回退 2D）。
- 服务器权威的房间制实时多人对战；1V1 采用 D1 快照轮询。
- 18 张 tile 地图在 3D 场景中的地形重建：`LEVELS` / `genWorld()` 作为**地图数据与选关元数据保留**，3D 战场为程序化写实港口场景，选关结果以 `tpsMission` 参数形式影响敌方强度、复活桩环带与 HUD 显示。
- 音效 / 音乐、手柄与触屏适配、内购支付、正式运营级安全（见 8.5、10）。
- 火箭筒与超强火箭筒（此前已从武器表、商城、掉落池、敌人配置、3D 模型与图片资源中彻底删除）。

### 1.5 成功指标（建议口径，当前无埋点实现）

| 指标 | 定义 | 当前可获取性 |
| --- | --- | --- |
| 试玩转化率 | 打开页面 → 进入 `state='tps'` 的比例 | 可由后端 `presence.playing` 间接估算 |
| 单局时长 | `TPS3D.start()` 到阵亡 / 退出的时长 | 仅结算画面展示，未上报 |
| 平均每局击杀 | 结算画面的击杀数 | 仅本地展示 |
| 复活桩摧毁率 | 单局被摧毁桩数 / 3 | `_debug.state()` 可读，未上报 |
| 改枪使用率 | 进入战斗时非出厂配件占比 | `localStorage['gf_gunmods']`，未上报 |
| 前端稳定性 | headless 回归 0 JS 异常 | 已实现，见第 9 章 |

---

## 2. 版本范围与现状基线

### 2.1 已实现功能清单

| 模块 | 状态 | 主入口 |
| --- | --- | --- |
| 越肩 3D 战斗（唯一引擎） | 已上线 | `tps3d.js` / `#tpsgl` |
| 出击配装（最多 2 把） | 已上线 | 大厅首项 → `state='tpsloadout'` |
| 枪箱 · 改枪台（7 槽 / 43 配件 / 10 属性） | 已上线 | 大厅 / 商城「枪 箱」 |
| 选关（18 关）、难度（3 档）、跑酷选关（10 阶） | 已上线 | 大厅对应菜单 |
| 商城 / 仓库 / 背包 | 已上线 | 大厅「老兵直接开战」→ 商城 |
| 账号登录 / 注册 / 游客试玩 | 已上线 | `state='login'`，`/api/login` |
| 好友 / 申请 / 黑名单 / 在线状态 | 已上线 | `state='friends'`，`/api/friends*` `/api/presence` |
| 1V1 房间 / 邀请 / 认输 / MVP | 已上线 | `state='duel'`，`/api/duel-*` |
| 统计与封禁后台 | 已上线 | `/api/stats` `/api/stats-users` `/api/ban` |
| 操作说明（6 页） | 已上线 | `state='manual'` |
| 复活桩 / 补给包 / 三段部位伤害 | 已上线 | `tps3d.js` 战斗循环 |

### 2.2 本版本变更范围（2D → 3D）

| 项 | 变更 |
| --- | --- |
| 删除 | 2D 横版战场渲染、2D 玩法状态机（`play / pause / dead / result / spectate`）、2D 物理与子弹模拟、`battle3d.js`（897 行）、`#gl` canvas、模式角标、2D 只读观战 |
| 删除规模 | `index.html` 由 5426 行降至约 3334 行（23 个 2D 绘制函数 + 64 个不可达 2D 玩法函数） |
| 统一 | `startGame()` / `startCampaign()` / `startFunGame()` / `startDuel()` / `startRealDuel()` / 商城开始按钮 / 选枪页全部转发 `enterTPS()` → `TPS3D.start(weapon, preset, mission)` |
| 画布 | 仅 `#tpsgl`（Three.js 战场）+ 透明覆盖的 `#cv`（HUD / 菜单 / 按钮命中） |
| 传参 | 新增 `tpsMission = { level, diff, fun, duel, label }`，由 `setTpsMission()` 校验后送入 3D 战场 |
| 兜底 | 主循环遇到残留 2D 状态自愈到 `home`，绝不回退 2D 画面 |

### 2.3 部署环境差异

| 环境 | 地址 | 更新方式 | 后端 `/api/*` |
| --- | --- | --- | --- |
| GitHub Pages | `mq2014.github.io/gunfire-v2-main/index.html?v=20261213full3d` | 随 `main` 分支自动更新，当前为最新版 | 无（纯静态，单机战斗完整可玩） |
| 官网（Cloudflare Pages） | `rainofbullets.aicreatehome.com` | 独立部署，需单独同步才含本轮改动 | 有（Pages Functions + D1） |
| WorkBuddy 应用分享版 | `gunfire-3d-tps.app.workbuddy.host`（带 `sharecode`） | 独立部署，需重新发布 | 无 |

> GitHub Pages 的 `cname` 仍为 `null`，官网域名为独立站点，二者不自动同步。

---

## 3. 用户流程与页面结构

### 3.1 核心用户旅程

```
登录页（游客试玩 / 登录注册）
  → 大厅 home
      ├─ 出击配装 tpsloadout（选最多 2 把枪） ──┐
      ├─ 枪箱 · 改枪台 gunsmith（7 槽配件）   │
      ├─ 选择关卡 levelselect / 娱乐跑酷选关   │ → enterTPS(opts)
      ├─ 商城 shop → 仓库 warehouse / 背包 bag │    → setTpsMission()
      ├─ 好友 friends → 1V1 房间 duel         │    → TPS3D.start()
      └─ 操作说明 manual                       ──┘
  → 战斗 state='tps'（唯一战斗状态）
      → 击杀 → 掉补给包 → 拾取 → 复活桩增援 → 摧毁桩 / 阵亡
  → 结算（再来一局 / 退出大厅，8 秒后自动回大厅）
  → 商城消费金币 / 仓库整理 / 改枪 → 下一局
```

### 3.2 页面状态清单（16 个）

| state | 页面 | 返回路径 |
| --- | --- | --- |
| `login` | 登录 / 注册 / 游客试玩 | 进入 `home` |
| `home` | 大厅（8 项菜单） | 退出登录回 `login` |
| `tpsloadout` | 出击配装（槽位 1 / 2 + 7 把枪） | ESC → `home` |
| `levelselect` | 18 关选关 | ESC → `home` |
| `funlevelselect` | 10 阶跑酷选关 | ESC → `home` |
| `weaponselect` | 选枪页 | ESC → `home` |
| `diffselect` | 难度选择 | → `shop` |
| `gunsmith` | 改枪台 | ESC → `gsFrom`（大厅或商城） |
| `shop` | 商城（含仓库 / 背包 / 枪箱 / 开始 3D 战斗） | ESC → `home` |
| `warehouse` | 仓库 | ESC → `shop` |
| `bag` | 背包 / 武器栏 | ESC 或 E → `shop` |
| `manual` | 操作说明 6 页 | ESC → `home` |
| `friends` | 好友 / 申请 / 黑名单 / 用户列表 / 统计视图 | ESC 逐层退出 |
| `duel` | 1V1 房间 | ESC → `home` |
| `mvscreen` | MVP 结算画面 | 5 秒或 ESC → `duel` |
| `tps` | 越肩 3D 战斗（含暂停菜单与阵亡结算覆盖层） | ESC 暂停 → 退出大厅 |

### 3.3 单局战斗循环

1. `TPS3D.start()` 读取 mission、配装与配件属性，重置玩家（HP 1000）、生成 3 座复活桩与 13 名敌人。
2. 玩家利用掩体 / 探头 / 开镜 / 侧瞄与 2 把枪交战；每座活桩每 3 秒增援 1 敌，活敌上限 18。
3. 击杀：白色 hitmarker → 击杀瞬间变红、得 2 金币、必掉 1 个**不消失的补给点**。
4. 拾取与开箱：站在补给点上 50% 回 100 血 / 50% +50 备弹（冷却 2.6s）；按空格跳跃开物资箱拿枪 / 护甲 / 子弹 / 血包 / 弹夹（冷却 3s）。补给点始终留在地上旋转。
5. 可选策略：射击摧毁复活桩（HP 100）以切断该桩增援；玩家跑离最近桩 > 62m 时三桩重新部署（已毁桩不复活）。
6. 生命归零：战斗冻结、镜头侧倒、释放鼠标、显示击杀数与存活时间，8 秒后自动回大厅；退出时血量复位。

---

## 4. 功能需求（FR）

> 验收标准以当前实现为事实基线，均可通过界面操作或 `TPS3D._debug.state()` 复核。

### FR-01 账号与登录

- 支持登录 / 注册（合并到 `/api/login`）、游客试玩（免登录，单机战斗完整可玩）。
- 真实注册用户才具备好友、决斗、在线状态等联网能力；`loginToken` 存 `localStorage['gf_token']`，重启自动恢复并上报 `presence('open')`。
- 密码为 SHA-256 + 随机盐（演示级，非慢哈希）。
- **验收**：游客可直接从登录页进大厅并进战斗；刷新后已登录用户保持登录态；封禁用户（`users.banned=1`）登录被拒。

### FR-02 大厅与出击配装

- 大厅 8 项菜单：3D 战术行动 · 出击配装、老兵直接开战、选择关卡、娱乐关卡跑酷选关、1V1 对战、好友、操作说明、枪箱改枪台。
- 配装页 2 个槽位，从 7 把枪中选择；同一把枪不重复占两槽（自动与另一槽互换）；可卸下留空；列表实时显示每把枪当前倍镜倍率与腰射精度。
- 配置写 `localStorage['gf_tps_pick']`，下次进游戏自动沿用；`buildLoadout()` 去重并强制截断到 2，`magCache` 分枪保存弹药，切枪不丢弹。
- 战斗中仅能在这 2 把之间切换（1 / 2 或滚轮），要换枪必须退回大厅重新配装。
- **验收**：传入 7 把枪被截断为 2；配装持久化生效；数字键仅 `Digit1-2` 有效；右下角 HUD 显示两把枪名与当前槽位。

### FR-03 越肩 3D 战斗核心

- 默认越肩第三人称（镜头在角色背后偏右，可见 3D 士兵背影），`T` 切第一人称 / 切回，HUD 右上显示当前视角。
- 越肩常态只显示 3D 人物，枪握在人物手上；仅第一人称 / 开镜 / X 侧瞄 / 检视 / 换弹显示视图模型（隐藏而非移除，枪口坐标仍参与计算）。
- WASD / 方向键自由移动（6.5）、Shift 疾跑（11）、空格跳跃（重力下坠与落地）；坐标不被边界 clamp，地面与远景随玩家无限延展，掩体走远后回收到附近。
- 鼠标 360° 无死角：增量驱动、停即停无惯性，水平与俯仰不设上限，欧拉角 `'YXZ'` 直接构造相机朝向；帧级统一消费 `lookDX/lookDY`，16 段 + 时间平滑防穿墙。
- 指针锁定：`requestPointerLock()` 在用户手势内调用，开局 `mousedown` 预锁并强制 reflow；首个 `mousemove` 丢弃、增量限幅 ±180px；禁用指针锁定的环境自动降级为「贴边续转」，连续 3 次被拒停止重试；HUD 开局约 7 秒显示说明并淡出。
- 战斗开始即隐藏鼠标光标，**仅 ESC 暂停**恢复光标；切出窗口不弹菜单、回来点击即可重锁。
- Q / E 左右探头（再按同键回正、按另一键换边），镜头横移 + 侧倾，身体同步倾斜，第一人称与越肩均生效。
- 行走动画：腿部交替、手臂反摆、身体起伏与侧倾，停步平滑收住；跳跃收腿，疾跑步频加快。
- 场景实体碰撞：旋转 AABB + 圆形推出解算，玩家与敌人不可穿过集装箱 / 木箱，撞墙沿墙滑走；掩体挡子弹与敌人视线；相机不穿墙。
- **验收**：鼠标停下视角立即停；俯仰可连续翻转不黑屏；抬头时相机高度不低于 0.55；`_debug.state()` 暴露 `pointerLocked / lockBlocked / lockFails / lockHintT / viewGunVisible / bodyVisible`。

### FR-04 瞄准与射击

- 左键开火（腰射），右键开镜，右键 + 左键开镜射击；射线从屏幕准心发出（瞄哪打哪）。
- 开镜：镜筒架在枪管上方，开镜时镜筒中心对准准心、枪身沉于镜下；镜片为透明玻璃，准心收在镜片圆形内部，四周柔和暗角且无遮挡黑环；FOV 随倍率收窄，镜片下缘显示倍率文字（如 `8× 倍镜`）。
- 倍镜倍率真实生效：`adsFov = clamp(60 / zoom, 8, 46)`，1× 机瞄 46°、3× 20°、4× 15°、8× 约 8°（约 8 倍放大）。
- ADS 帧率无关指数收敛 `adsK = 1 - exp(-dt/adsTau)`；高倍镜额外加速，配件影响限制在 `0.82~1.25`；FOV 用 `0.68×adsTau` 单独收敛，视图模型抬枪 24ms。
- X 侧瞄：镭射槽装任意镭射后按 X 切换，枪身倾斜约 45°、可见镭射光束与命中点，**镭射方向即弹道**；据枪稳定性决定镭射点晃动；未装镭射提示先去枪箱装备；右键开镜或再按 X 恢复；侧瞄 HUD 只保留一个中心红点（无红圈）。
- 腰射三档：出厂腰射精度不满（`hipPct = 34 + 配件加成`，封顶 88%），按准心目标距离分近 / 中 / 远三档放大散布；开镜与侧瞄走各自弹道，不受腰射档位影响；HUD 准心随档位张开并显示「腰射 xx% · 近/中/远距 · 易脱靶」。
- 后坐力：开火时枪口上抬（枪身后坐 + 镜头同步抬头），腰射与开镜均生效，停火快速回落；连续射击准星扩散。
- **验收**：`_debug.state()` 可读 `zoom / adsFov / cameraFov / adsTau / adsBlend / hip`；1× / 4× / 8× 收敛与收镜行为符合第 5.3 节 τ 表。

### FR-05 武器、换弹与检视

- 7 把可用枪各有独立 3D 模型（手枪、霰弹枪、机枪、反弹枪、狙击枪、冲锋枪、突击步枪）：机匣配色、枪管长度、镜筒大小、枪托样式各不相同；另有一个 `knife` 近战条目不进入配装。
- `R` 换弹：自动收镜 → 整枪下沉侧翻 → 旧弹匣退出 → 新弹匣插回 → 拉枪栓 → 回正；第三人称角色同步抬手，HUD 显示进度条；换弹期间禁止开火与切枪；打空弹匣自动触发。
- `V` 快速翻转检视；`J` 经典检视三段（看左 → 看右 → 拉枪栓）；检视时禁止开火。
- 两把枪各自保留弹匣与备弹；战场使用独立备弹，不影响商城 / 仓库物资数据。
- **验收**：换弹动画期间开火无效；切枪后原枪弹匣读数保持。

### FR-06 部位伤害与命中反馈

- 士兵模型拆出头 / 躯干 / 腿 / 手臂独立命中盒，`hitPartOf()` 向上查找 `userData.part`，按 `PART_DMG = { head:3, body:1, limb:0.45 }` 结算；躯干命中盒顶端止于颈部，避免被抢判成爆头。
- 命中时 hitmarker、伤害数字、命中火花与敌人全身闪光一律白色；击杀瞬间整组变红（`#ff3b30`）并显示「击杀」。
- 爆头 hitmarker 为 8 根短杠（每象限 2 条平行线），躯干 / 四肢为 4 杠标准 X，旁边标注「爆头 / 躯干 / 四肢」；白色 hitmarker 带深色描边 / 底衬保证亮背景可见。
- 命中后敌人泛白后仰、迸出白色火花。
- **验收**：同一武器打头 / 躯干 / 四肢的伤害数字满足 3 : 1 : 0.45 比例关系（含取整与最低伤害保护 `Math.max(1, ...)`）。

### FR-07 复活桩与敌方 AI

- 开局在玩家周围随机 3 个位置生成红色发光复活桩：约 3.3m 高金属底座 + 立柱 + 红色发光核心 + 旋转能量环 + 顶部信标 + 冲天红色光柱；避开掩体、彼此间隔 ≥ 15m，几十米外可定位。
- 桩出现后一并出现 13 名敌人，随机复活在各桩四周 2.5–8m；每座桩独立每 3 秒增援 1 敌，新敌人一律从桩四周出生；旧的「玩家附近凭空补充」逻辑停用。
- 全场活敌上限 18（到上限本轮跳过）；玩家跑离最近桩 > 62m 时三桩重新随机部署（已摧毁的桩保持摧毁状态）。
- 桩可被射毁（HP 100）：命中扣血，摧毁后核心熄灭、桩体倒下并停止该桩刷怪。
- HUD 左上角实时显示「复活桩 N/3 · 敌军 N/18」。
- 敌人 AI：巡逻追击、侧向移动、间歇射击、受击瞬间停顿；敌人同样受实体碰撞约束。
- **验收**：`spireTick(3000)` 恰好 +3 敌；摧毁 1 桩后同间隔 +2；达到 18 停刷；真实射线可打桩；`_debug.state()` 暴露 `spires / spireSpawned / maxEnemies`。

### FR-08 补给、金币与结算

- 每名敌人击杀**固定掉落** 1 个补给点（圆角黄铜箱 + 三颗立起子弹 + 白色医疗十字 + 旋转光环 / 地面光圈 / 淡金光柱）。
- 1.8m 内自动拾取，**50% 回 100 血 / 50% +50 备弹**（`healFromPickup(100)` 上限 `maxHp = 1000`），领取冷却 2.6s；**拾取后不消失**，继续在地上旋转；上限 24 个，超出回收最旧的，重开局清空。
- 站在补给点上按**空格跳跃**即 `openCrate()`：按权重随机产出 `gun / armor / ammo / medkit / mag / hp`，开箱冷却 3s，**开完也不消失**；背包等级越高枪 / 护甲权重越大。换枪只替换当前槽（配装仍最多 2 把）。
- 消耗品：**F** 用血包（回 100 血）、**G** 用快速弹夹（直接补满弹匣）；容量 `bagCap = 2 + bag×2`。
- 击杀获得 2 金币（`p.coins += 2`）。
- 中弹红屏闪烁并扣血；生命归零阵亡，战斗冻结、镜头侧倒、释放鼠标，结算画面显示击杀数与存活时间，可选「再来一局 / 退出到大厅」，8 秒后自动回大厅；退出时血量复位。
- ESC 暂停：打开暂停菜单并释放指针锁定、恢复光标，可选「继续游戏 / 选择武器 / 切换视角 / 重新开始 / 退出到大厅」，再按 ESC 继续；暂停完全冻结。`pointerlockchange` 兜底触发暂停，250ms 去抖，仅「之前确实锁定过」的解锁事件判定为 ESC；恢复时遇重锁冷却期自动延时重试。
- **验收**：`setCrateRoll(0)` 固定回血分支时生命差 100 且备弹不变，`setCrateRoll(1)` 固定备弹分支时备弹差 50 且生命不变；拾取后 `pickups` 数量不减且旋转角递增；空格开箱后 `opens=1`、冷却内再开返回 `null`；用 `freezeEnemies(true)` 隔离敌人射击干扰。

### FR-09 枪箱 · 改枪系统

- 入口：大厅「枪箱 · 改枪台」或商城「枪 箱」标签，`state='gunsmith'`，ESC 返回来源页。
- 7 个改枪位：后握把 / 前握把 / 枪管 / 后托 / 倍镜 / 增高架 / 镭射；43 个通用配件**全部枪型通用**；每把枪有不同出厂属性底子（`MOD_BASE`），同一配件在不同枪上收益不同。
- 10 项属性：开镜速度 / 稳定性 / 据枪稳定性 / 机动性 / 换弹速度 / 射击精度 / 伤害 / 射程 / 腰射精度 / 隐蔽性。
- 配置写 `localStorage['gf_gunmods']`；`gunModStats(wk)` 汇总属性、倍镜倍率、增高架高度、镭射标记、配件配色与 `hipPct`。
- 界面：左列选枪（7 把）、中列 7 槽左右箭头切换、右列 10 项属性条实时预览，显示「已装 N/7」「镭射已装 → X 侧瞄可用」。
- 3D 生效链：`refreshMods()` / `modStat()` / `modMul()` → 开镜、后坐、散布、伤害、射程、换弹、移动速度、敌人察觉；`applyModVisuals()` → `makeViewModel()` 的 7 个挂点；`applyWorldGun()` → 第三人称人物手上的枪同步重建（倍镜倍率决定镜筒长度与物镜口径、枪管配件改长度与枪口装置、无托去掉枪托、镭射 / 增高架 / 握把按槽长出），枪口火焰与曳光弹也从这把枪发出。
- **验收**：改枪后进图，`_debug.state()` 的 `worldGun / zoom / adsTau / hip / stats` 与改枪台预览一致；8 倍镜进图为约 8° 视野且第三人称枪上有长镜筒。

### FR-10 关卡、难度与任务参数

- 18 关战役地图数据（`LEVELS`）、10 阶娱乐跑酷（`FUN_LEVELS`）、3 档难度（`DIFFS`：简单 / 困难 / 地狱）与选关界面原样保留。
- `setTpsMission(o)` 把 `level / diff / fun / duel / label` 校验后送入 `TPS3D.start(weapon, preset, mission)`；`start()` 据此计算 `enemyHp / enemyDmg`、复活桩布点环带（`20 + level × 1.8` 起算）与 HUD 任务文字。
- HUD 右上显示「关卡 · 难度 · 跑酷 / 1V1」；重开局保留 mission。
- 娱乐跑酷 / 1V1 训练与真实对战全部进同一套 3D 战场，仅任务参数不同。
- **验收**：第 6 关 + 地狱难度进图时 `mission.level=5 / diff=2 / enemyHp=160 / enemyDmg=30`；重开局 mission 不丢失。

### FR-11 商城、仓库与背包

- 商城标签与购买流程保留；左下角保留仓库并新增「背包」入口；底部改为「开 始 3D 战 斗」（`tpsStart:true`，在用户手势内预锁指针）。
- 武器栏按槽位类型（`barSlotType()`）区分为手枪 / 主武器；`freeBarSlot()` 与 `canCarry()` 支撑购买与容量判断。
- 战场使用独立备弹，不影响商城 / 仓库物资数据。
- **验收**：商城 → 仓库 / 背包 / 改枪台可正常进出；商城开始按钮进入 `state='tps'` 且指针可锁定。

### FR-12 好友、黑名单与在线状态

- 账号查找、发送 / 接受 / 拒绝好友申请、好友列表；好友关系仅存在于真实注册用户之间（`friends.status: pending | accepted`）。
- 在线状态由客户端心跳上报，服务端只存真值不模拟（`presence.status: open | playing | offline`）；`state==='tps'` 上报「游戏中」。
- 主循环每帧执行 `friendHeartbeat(dt)` 与 `presenceTick(dt)`；邀请轮询 4 秒、等待轮询 1.5 秒。
- **验收**：好友列表与在线状态来自 `/api/*` 返回，不出现模拟数据；黑名单视图可逐层 ESC 退出。

### FR-13 1V1 房间与邀请

- 1V1 房间、邀请 / 接受 / 拒绝 / 认输、训练假人与真实对战；对战本身进越肩 3D；2D 只读观战已删除。
- 邀请仅真实注册好友之间且被邀请人在线；房间快照 / 子弹事件 / 比分 / 回合阶段存 `duel_rooms`，D1 轮询同步（非 WebSocket、非服务端权威）。
- MVP 结算画面 `mvscreen` 展示 5 秒或按 ESC 返回房间。
- **验收**：邀请弹窗在非对局界面覆盖显示；`duelTickLoop(dt)` 与邀请轮询按节流周期运行。

### FR-14 统计与后台管理

- `/api/stats` 全站统计、`/api/stats-users` 用户名单、`/api/ban` 封禁 / 解封、`/api/blacklist` 黑名单。
- `users` 表记录 `logged_in_at`（是否登录过）与 `ever_played`（是否上报过 playing），用于统计口径。
- **验收**：后台面板可读取统计与用户列表，封禁后该账号登录被拒。

### FR-15 说明书与 HUD

- 操作说明 6 页自动折行，内容已同步为「2D 已删除、全模式越肩 3D、地图与商店仓库保留、护甲 / 背包配装、补给点 50/50 与空格开物资箱」等最新表述。
- HUD 覆盖层元素：准心与腰射档位提示、生命 / 备弹、两把枪名与槽位、复活桩与敌军计数、关卡 / 难度 / 模式、当前视角、探头方向、换弹进度、命中反馈、开局操作提示（约 7 秒淡出）。

---

## 5. 数值设计

### 5.1 武器表（`WEAPONS`，8 个条目 / 7 把可配装）

| key | 名称 | 弹匣 | 射速(ms) | 单发伤害 | 弹丸 | 散布 | 射程 | 自动 | 换弹(ms) | 3D 特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `pistol` | 手枪 | 10 | 280 | 10 | 1 | 0.025 | 520 | 否 | 900 | 短小枪身 |
| `shotgun` | 霰弹枪 | 10 | 780 | 10 | 5 | 0.20 | 280 | 否 | 1200 | 双管木质泵动 |
| `mg` | 机枪 | 125 | 67 | 20 | 1 | 0.085 | 640 | 是 | 2000 | 大弹鼓 + 两脚架 |
| `bounce` | 反弹枪 | 100 | 180 | 10 | 1 | 0.03 | 560 | 是 | 1500 | 发光线圈，反弹 10 / 溅射 5 |
| `sniper` | 狙击枪 | 5 | 1300 | 85 | 1 | 0.004 | 920 | 否 | 1600 | 木质枪托 + 超长瞄准镜，穿透 2 |
| `smg` | 冲锋枪 | 40 | 85 | 9 | 1 | 0.13 | 360 | 是 | 1400 | 折叠托 |
| `rifle` | 突击步枪 | 30 | 130 | 18 | 1 | 0.05 | 600 | 是 | 1500 | 标准步枪 |
| `knife` | 刀（近战） | 0 | 1000 | 0 | 1 | 0 | 34 | 是 | 0 | 不进入 3D 出击配装 |

> 3D 战场的实际伤害还会叠加配件「伤害」属性与部位倍率；上表为武器基础参数。

### 5.2 关卡、难度与敌方强度

| 项 | 值 |
| --- | --- |
| 战役地图 | 18 关（`LEVELS`，含主题配色、地形、平台、梯子、木箱、敌人配置、目标点） |
| 娱乐跑酷阶 | 10 阶（`FUN_LEVELS`：缓坡 / 碎石坡 / 峡谷 / 峭壁 / 裂谷 / 云端栈道 / 断崖 / 风暴崖 / 绝壁 / 天梯） |
| 难度 | 3 档：`easy / hard / hell` |
| 敌方血量 | `enemyHp = 100 + level × 6 + diff × 15` |
| 敌方伤害 | `enemyDmg = 18 + level × 1.2 + diff × 3` |
| 复活桩环带 | `ring = 20 + mission.level × 1.8`，再叠加 `rnd() × 22` |
| 示例 | 第 6 关（`level=5`）+ 地狱（`diff=2`）→ `enemyHp=160 / enemyDmg=30` |

原 2D 难度倍率（`dmgMul / espeed / detectM / hearMul / lenMul / eMul / dropMul`）作为数据保留在 `DIFFS`；3D 战场主要通过上述 `enemyHp / enemyDmg` 与环带参数体现关卡 / 难度差异。

### 5.3 ADS 开镜数值

| 公式 / 参数 | 值 |
| --- | --- |
| 收敛 | `adsK = 1 - exp(-dt / adsTau)`（帧率无关） |
| 高倍加速 | `zoomAccel = 1 + min(1.4, (zoom - 1) × 0.20)` → 4× 1.6×、8× 2.4× |
| 配件影响 | `adsAttr` 钳制在 `0.82 ~ 1.25`（避免 8 倍镜 `-22` 属性惩罚抵消提速） |
| 时间常数 | `adsTau = max(8, 40 / adsAttr / zoomAccel)` ms |
| 实测 τ | 1× 约 43ms、4× 约 30ms、8× 约 20ms（旧版 8× 约 150ms，提速约 7 倍） |
| 视野 | `adsFov = clamp(60 / zoom, 8, 46)`；未开镜基准 72°，侧瞄 66° |
| FOV 收敛 | `fovK = 1 - exp(-dt / max(6, adsTau × 0.68))` |
| 视图模型抬枪 | 24ms（原 70ms） |
| 倍镜档位 | 1 / 1 / 1.5 / 3 / 4 / 6 / 8（`MOD_POOL.scope`，7 个） |

### 5.4 腰射三档（`HIP_TIERS`）

| 档位 | 目标距离 | 散布倍率 | 颜色 |
| --- | --- | --- | --- |
| 近距 | ≤ 12m | 1.0 | `#a8d8a0` |
| 中距 | 12–26m | 2.2 | `#e0c060` |
| 远距 | > 26m | 4.2 | `#e0805a` |

- 出厂腰射精度 `hipPct = 34 + 配件加成`，封顶 **88%**（任何配置都到不了 100%）。
- 实际散布系数 `hipSpreadMul(tier) = (1.45 - hipPct / 100 × 1.05) × HIP_TIERS[tier].mul`。
- 目标距离由准心方向探测射线取得（`aimTargetDistance()`），未命中时退回最近敌人距离。

### 5.5 伤害与反馈

| 部位 | 倍率 | hitmarker | 文案 |
| --- | --- | --- | --- |
| 头部 | 3.0 | 8 根短杠（每象限 2 条平行线） | 爆头 |
| 躯干 | 1.0 | 4 根杠标准 X | 躯干 |
| 四肢 | 0.45 | 4 根杠标准 X | 四肢 |

命中反馈白色（带深色底衬），击杀瞬间整组变红 `#ff3b30`；伤害结算 `Math.max(1, round(dmg × 倍率))`。

### 5.6 复活桩 / 补给 / 生命

| 项 | 值 |
| --- | --- |
| 复活桩数量 / HP | 3 座 / 每座 100 HP |
| 桩最小间距 | ≥ 15m（避开掩体） |
| 开局敌人 | 13 名，随机分布在各桩四周 2.5–8m |
| 增援频率 | 每座活桩每 3000ms 1 敌 |
| 活敌上限 | 18 |
| 重部署阈值 | 玩家距最近桩 > 62m |
| 补给点 | 必掉 / 50% 回 100 血 / 50% +50 备弹 / 拾取半径 1.8m / 不消失（上限 24 个） / 领取冷却 2.6s |
| 物资箱 | 站在补给点上空格开启 / 6 类奖励 / 冷却 3s / 背包等级提高稀有权重 |
| 护甲 / 背包 | 护甲 0–3 级（5/10/20 次抵挡，减伤 65%）；背包 0/2/4/6 级（`bagCap = 2 + bag×2`） |
| 玩家生命 | 初始与上限均为 1000 |
| 击杀奖励 | 2 金币 |

### 5.7 配件与属性

| 槽位 | 配件数 | 特殊效果 |
| --- | --- | --- |
| 后握把 `rear` | 6 | 影响据枪稳定 / 开镜 / 腰射 |
| 前握把 `fore` | 6 | 垂直 / 斜角 / 折叠 / 两脚架等外观型号 |
| 枪管 `barrel` | 6 | 短 / 长 / 消音 / 消焰 / 重型，改长度与枪口装置 |
| 后托 `stock` | 6 | 无托配置直接去掉枪托 |
| 倍镜 `scope` | 7 | `zoom` 决定倍率、镜筒长度与物镜口径 |
| 增高架 `riser` | 6 | `riser` 抬高镜筒；45° 倾斜座带 `canted` |
| 镭射 `laser` | 6 | `laser:1` 解锁 X 侧瞄，`c` 决定光束 / 红点颜色 |
| **合计** | **43** | 全部枪型通用 |

10 项属性 key：`ads / stab / hold / mob / reload / acc / dmg / range / hip / conceal`；`MOD_BASE` 为 7 把枪各自的出厂底子（例如狙击枪 `ads:-18, acc:20, dmg:20, range:22`；手枪 `mob:12, conceal:14`）。

---

## 6. 操作与交互规格

| 输入 | 行为 | 约束 |
| --- | --- | --- |
| W / A / S / D、方向键 | 自由移动 | 无边界 clamp |
| Shift | 疾跑（速度 6.5 → 11） | — |
| 空格 | 跳跃；站在补给点上同时开启物资箱 | 跳跃需在地面；开箱冷却 3s |
| F / G | 使用血包 / 快速弹夹 | 需有库存且背包容量未满 |
| 鼠标移动 | 360° 转视角（右移视角右转） | 停即停、无惯性、无俯仰上限 |
| 左键 | 开火 / 腰射 | 换弹、检视期间禁止 |
| 右键 | 开镜（ADS） | 镜片透明、准心收进镜片 |
| 右键 + 左键 | 开镜射击 | — |
| R | 换弹 | 六段动画，期间禁止开火 / 切枪 |
| V | 快速翻转检视 | 检视期间禁止开火 |
| J | 经典三段检视 | — |
| T | 越肩 / 第一人称切换 | HUD 显示当前视角 |
| Q / E | 左 / 右探头 | 再按同键回正，按另一键换边 |
| X | 侧瞄镭射开关 | 需装镭射；换弹 / 检视期间不可切换 |
| 1 / 2、滚轮 | 在携带的 2 把枪间切换 | 仅 `Digit1-2` 生效 |
| ESC | 暂停 / 继续，恢复或隐藏鼠标 | 唯一显示光标的时机；250ms 去抖 |

---

## 7. 技术方案与架构

### 7.1 分层

```
浏览器
  ├─ #tpsgl  Three.js WebGLRenderer（PBR 材质 / 程序化贴图 / 软阴影 / 集装箱木箱 / 水面与港口剪影）
  │            └─ tps3d.js：场景、相机、输入、移动与碰撞、Raycaster、敌人 AI、复活桩、补给、HUD、暂停结算
  └─ #cv     Canvas 2D 透明覆盖层：菜单 / 商城 / 仓库 / 好友 / 按钮命中，战斗时仅画 HUD
               └─ index.html 内联 JS：状态机、数据层、商城 / 仓库 / 改枪台 / 配装 / 后端请求

Cloudflare Pages Functions（/api/*，20 个路由）
  └─ D1 gunfire-db（users / friends / presence / duel_invites / duel_rooms）
```

### 7.2 关键文件

| 文件 | 职责 |
| --- | --- |
| `index.html` | 游戏主体单文件：内联 CSS/JS、状态机、菜单、商城 / 仓库 / 好友 / 登录 / 说明书、地图数据、出击配装、枪箱、HUD 覆盖层按钮命中 |
| `tps3d.js` | 唯一战斗引擎（约 2916 行），含 `_debug` 测试接口 |
| `vendor/three.min.js` | 本地 Three.js r149（离线可用） |
| `functions/api/_auth.js` | 共享鉴权：SHA-256 加盐 + 无状态签名 token（以下划线开头，不成路由） |
| `functions/api/*.js` | 20 个 API 路由 |
| `schema.sql` | D1 建表脚本（5 张表 + 索引） |
| `wrangler.toml` | Pages 项目名 `gunfire-v2`、`pages_build_output_dir="."`、D1 绑定 `DB` |
| `gunimg/` | 6 类武器图片资源（base64 内联于 `index.html`，火箭筒图已删） |
| `versions/` | 历史版本快照与回滚脚本 |
| `SECURITY.md` | 演示级安全说明与正式部署整改清单 |

### 7.3 关键数据流

1. **任务参数**：选关 / 难度 / 模式 → `setTpsMission()` → `enterTPS(opts)` → `TPS3D.start(wp, lo, mission)` → `T.mission / enemyHp / enemyDmg / spireSpot() / HUD`。
2. **出击配装**：`tpsPick`（`localStorage['gf_tps_pick']`）→ `tpsPickList()` → `player.bar` → `buildLoadout()` 截断到 2 → `magCache` 分枪弹药。
3. **配件属性**：`gunMods`（`localStorage['gf_gunmods']`）→ `gunModStats(wk)` → `refreshMods()` / `modStat()` / `modMul()` → 战斗数值；`applyModVisuals()` / `applyWorldGun()` → 视图模型与第三人称枪外观。
4. **补给**：`spawnAmmoPickup()` → `T.pickups`（常驻旋转）→ `grabCrate()` 50/50 → `healFromPickup(100)` 或 `T.reserve += 50`；`openCrate()` → `grantLoot()` → `setGear()` / `selectWeapon` 同步回大厅存档。
5. **联网**：`apiGet` / `apiPostAuth` → `/api/*` → D1；主循环 `friendHeartbeat` / `presenceTick` / `duelTickLoop` 节流轮询。

### 7.4 后端接口（20 个路由）

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/api/login` | 登录 / 注册（合并接口） |
| GET | `/api/profile` | 用户资料 |
| GET | `/api/users-lookup` | 账号查找 |
| GET | `/api/friends` | 好友列表 |
| POST | `/api/friend-request` | 发送好友申请 |
| GET | `/api/friend-requests` | 待处理申请 |
| POST | `/api/friend-accept` | 接受申请 |
| POST | `/api/friend-reject` | 拒绝申请 |
| GET | `/api/blacklist` | 黑名单 |
| POST | `/api/presence` | 在线状态心跳上报 |
| POST | `/api/duel-invite` | 发起 1V1 邀请 |
| GET | `/api/duel-invites` | 邀请轮询 |
| POST | `/api/duel-accept` | 接受邀请 |
| POST | `/api/duel-decline` | 拒绝 / 取消邀请 |
| POST | `/api/duel-resign` | 认输 |
| POST | `/api/duel-spectate` | 观战相关 |
| POST | `/api/duel-tick` | 房间快照 / 子弹事件同步 |
| GET | `/api/stats` | 全站统计 |
| GET | `/api/stats-users` | 用户名单统计 |
| POST | `/api/ban` | 封禁 / 解封 |

> 无独立 `register` / `logout` / `me` 路由；`_auth.js` 不是路由。GitHub Pages 为纯静态托管，上述接口需 Cloudflare Pages Functions + D1 部署。

### 7.5 数据表（`schema.sql`）

| 表 | 关键字段 |
| --- | --- |
| `users` | `name / account / pw_hash / salt / created_at / logged_in_at / ever_played / banned`；`lower(name)` 唯一索引 |
| `friends` | `user_id / friend_id / status(pending\|accepted) / created_at`，`UNIQUE(user_id, friend_id)` |
| `presence` | `user_id(PK) / online / status(open\|playing\|offline) / updated_at` |
| `duel_invites` | `id / from_account / to_account / status / room_id / seed / created_at / updated_at` |
| `duel_rooms` | `room_id / status / host_snap / guest_snap / host_bullets / guest_bullets / host_score / guest_score / phase / phase_until / round_closed / winner / updated_at` |

### 7.6 本地存储键

| key | 内容 |
| --- | --- |
| `gf_token` / `gf_name` | 登录 token 与用户名 |
| `gf_tps_pick` | 出击配装（最多 2 把枪） |
| `gf_gunmods` | 每把枪 7 槽配件索引 |
| 其余 | 商城 / 仓库 / 用户等本地数据（沿用既有实现） |

---

## 8. 非功能需求

### 8.1 性能与渲染

- `requestAnimationFrame` 主循环，`dt = min(48, ts - lastT || 16)`；ADS / FOV / 相机平滑均按 `dt` 计算，帧率无关。
- 对象池、程序化材质与贴图、随玩家回收远处掩体；地面与远景随玩家无限延展。
- `updateMatrixWorld(true)` 保证射线命中与调试同步。

### 8.2 兼容性与运行方式

- 前端零构建；3D 引擎需通过 HTTP 打开（`python -m http.server 8000` 等），`file://` 下浏览器会阻止 `tps3d.js` 加载且**不会回退 2D**。
- 指针锁定不可用的环境（如内嵌预览 iframe）自动降级为贴边续转，并提示在浏览器新标签页打开获得完整锁定。
- 账号 / 好友 / 决斗需 `wrangler d1 execute gunfire-db --file=schema.sql` 与 `wrangler pages dev .`。

### 8.3 可测试性

- `TPS3D._debug.state()` 暴露：`mission / enemyHp / enemyDmg / spires / spireSpawned / maxEnemies / loadout / gear / quality / crateNear / crateMsg / pickups / zoom / adsFov / cameraFov / adsTau / adsBlend / worldGun / viewGunVisible / bodyVisible / pointerLocked / lockBlocked / lockFails / lockHintT / hip` 等。
- `TPS3D._debug` 提供：`spireTick / spawnSpires / damageSpire / viewSpire / setEnemyDist / setPos / canted / refreshMods / setMod / move` 以及 `quality() / gear() / setGear() / freezeEnemies() / setCrateRoll() / crateNear() / grabCrate() / openCrate() / grantLoot() / useMedkit() / useMag()` 等验证入口。
- headless Edge / CDP 回归脚本位于临时目录 `C:/Users/86134/AppData/Local/Temp/gf_shot/`：`cdp_quality_loot.mjs`、`cdp_full3d.mjs`、`cdp_rounded.mjs`、`cdp_loadout_ads.mjs`、`cdp_spires.mjs`（`cdp_heal200.mjs` 依赖已删除的 2D 函数，已废弃）。

### 8.4 可维护性

- 单一战斗引擎，2D 死代码已清理（`purge2d.mjs` / `deadcode.mjs` 曾用于精确块删除与引用闭包分析）。
- 说明书 6 页、README、`.workbuddy/memory/2026-12-13.md` 与 `.workbuddy/memory/2026-12-20.md` 与实现保持同步。

### 8.5 安全（演示级，见 `SECURITY.md`）

- `_auth.js` 的 `SECRET` 硬编码 `gunfire-v2-static-secret-v1`，可伪造任意用户 token。
- `ban.js` 后台密码 `ADMIN_PASS` 默认回落 `asdfghjkl`，`stats` / `stats-users` 为无鉴权公开接口。
- 密码哈希为 SHA-256 + 随机盐，未做 Argon2 / bcrypt。
- 正式部署整改项：注入 `GUNFIRE_SECRET`、设置 `GF_ADMIN_PASS`、为管理接口加服务端鉴权与速率限制、换慢哈希、轮换已泄露 SECRET。

---

## 9. 验收与回归结果

| 回归脚本 | 覆盖 | 结果 |
| --- | --- | --- |
| `cdp_quality_loot.mjs` | 2× 画质缓冲、阴影 / 贴图 / 各向异性、配装页护甲与背包、护甲减伤、暂停装备子页、50/50 拾取、补给点不消失、空格开箱与冷却、6 类奖励、F/G 消耗品（18 项） | **18/18 通过，0 JS 异常** |
| `cdp_full3d.mjs` | 2D 画布 / 引擎 / 函数不存在、源码无 2D 状态、各入口进 TPS、关卡难度传参、仓库 / 背包 / 改枪台可用、补给点 50% 回血分支且不消失、开镜 τ（22 项） | **22/22 通过，0 JS 异常** |
| `cdp_loadout_ads.mjs` | 配装点击 / 持久化 / 去重、进图恰好 2 把、切枪限制、1×/4×/8× 收敛与收镜、传入 7 把被截断（11 项） | **11/11 通过，0 JS 异常** |
| `cdp_spires.mjs` | 3 桩随机且间隔、开局 13 敌、`spireTick(3000)` +3、摧毁一桩后 +2、上限 18 停刷、真实射线打桩、跑远重部署（11 项） | **11/11 通过** |
| `cdp_rounded.mjs` | 圆润人物与界面、模型自检、三段部位伤害、补给点掉落（14 项） | **14/14 通过，0 JS 异常** |
| `cdp_heal200.mjs` | 已废弃：依赖 2D 时代 `tryPickup()` / `stepDrops()`，补给校验已迁到 `cdp_quality_loot.mjs` | — |

其他验收：`node --check tps3d.js` 与 `index.html` 内联脚本 `new Function()` 语法校验通过；截图人工核对 3D 人物、1920×1080 画质、复活桩计数、补给点开箱提示、配装 2/2；线上 `index.html` 核对 `battle3dScript:false / tpsgl:true / glCanvas:false / tpsMission:true / statePlay:false`；基线提交 `58cfda4` 与本轮增量提交 `978082b` 均已推 `origin/main`，GitHub API 核对远端 HEAD 一致。

---

## 10. 已知问题、风险与后续规划

| 优先级 | 事项 | 影响 | 建议 |
| --- | --- | --- | --- |
| P0 | `TPS3D.start()` 内 `var lv = clamp(m.level | 0, 0, 9)`，`LEVELS.length === 18` | 第 11–18 关的 `enemyHp / enemyDmg / spireSpot` 按第 10 关封顶，选关后半段强度不再变化 | 上限改为动态读取关卡数或由 `g('LEVELS')` 传入，并补一组第 11–18 关的 CDP 用例 |
| P0 | 官网与 WorkBuddy 分享版为独立部署 | 用户从官网进入可能仍看到旧版本 | 单独同步本轮改动；明确 GitHub Pages 才是随 `main` 自动更新的最新版 |
| P1 | 演示级服务端凭据硬编码 | 可伪造 token、可越权封禁、统计接口泄露账号名单 | 按 `SECURITY.md` 6 项整改；已公开 SECRET 必须轮换 |
| P1 | 18 张 tile 地图数据保留，但 3D 战场为程序化港口场景 | 「选择关卡」目前只影响战场参数与 HUD，不改变地形 | 若需真正「18 张 3D 地图」，需新增关卡地形生成需求与排期（属于新功能，不属于本版本缺陷） |
| P2 | 无埋点 / 指标上报 | 第 1.5 节指标多数只能本地观察 | 定义上报事件与接口，注意与统计后台鉴权一并整改 |
| P2 | 1V1 为 D1 快照轮询 | 非服务端权威，存在延迟与一致性限制 | 如要竞技化，评估 Durable Objects / WebSocket 方案 |
| P2 | 无音效、手柄与触屏适配 | 影响手感与移动端可玩性 | 作为独立版本需求评估 |
| P3 | `index.html` 仍为约 3334 行单文件 | 大文件维护成本 | 可渐进拆分为数据层 / UI 层 / 网络层模块（注意零构建约束） |

---

## 附录 A：术语表

| 术语 | 含义 |
| --- | --- |
| ADS | Aim Down Sights，开镜瞄准 |
| TPS | Third-Person Shooter，越肩第三人称射击；本项目特指 `TPS3D` 引擎 |
| 复活桩 | 可被射毁的敌方增援装置，全场 3 座，每座每 3 秒生成 1 敌 |
| 补给点 / 物资箱 | 击杀必掉且不消失的旋转物资箱；站上去 50% 回 100 血 / 50% +50 备弹，按空格开箱得枪 / 护甲 / 子弹 / 血包 / 弹夹 |
| 出击配装 | 进图前在大厅选择的最多 2 把枪（`tpsPick`） |
| 改枪台 / 枪箱 | 7 槽 43 配件 10 属性的配件配置界面（`gunsmith`） |
| 腰射 | 不开镜、不侧瞄的直接射击，按距离分近 / 中 / 远三档散布 |
| X 侧瞄 | 装镭射后按 X 倾斜据枪，镭射方向即弹道 |
| hitmarker | 命中反馈标记，白色普通命中 / 红色击杀，爆头 8 杠 |
| mission | `tpsMission`，把关卡 / 难度 / 模式传入 3D 战场的参数对象 |
| presence | 在线状态上报（`open / playing / offline`） |

## 附录 B：参考

- 在线游玩：https://mq2014.github.io/gunfire-v2-main/index.html?v=20261213full3d
- 官网（独立部署）：https://rainofbullets.aicreatehome.com/
- 项目说明：`README.md`；安全说明：`SECURITY.md`；建表脚本：`schema.sql`；部署配置：`wrangler.toml`
- 当日实现记录：`.workbuddy/memory/2026-12-13.md`

---

## 11. v2.1 增量变更记录（2026-12-20）

| 需求 | 实现 | 关键位置 |
| --- | --- | --- |
| 画质调高、像素拉高 | WebGL 与 HUD 双画布 2× 超采样（1920×1080）、贴图 256、阴影 2048、各向异性 8、几何细分提升 | `index.html` 的 `HUD_SCALE` / `ctx.scale`；`tps3d.js` 的 `RENDER_SCALE / TEX_SIZE / SHADOW_SIZE / noiseTex() / init()` |
| 补给 50/50 | 掉落时决定 `roll`，`grabCrate()` 按 50% `healFromPickup(100)` / 50% `T.reserve += 50`，冷却 2.6s | `spawnAmmoPickup() / crateRoll() / grabCrate() / updatePickups()` |
| 捡完不消失、留在地上转 | 拾取与开箱都不移除 `T.pickups` 对象；只在超过 `MAX_CRATES = 24` 时回收最旧的 | `updatePickups()` 的 `phase` 旋转与 `MAX_CRATES` |
| 站在上面跳打开箱子 | 空格先 `openCrate(T.crateNear)` 再照常起跳；`CRATE_LOOT` 六类奖励，冷却 3s | `bindInput()` / `openCrate() / grantLoot()` |
| 3D 内可选护甲 / 武器背包 | `tpsGear` + `gf_tps_gear` + `tpsMission.armor/bag`；配装页与暂停菜单「装备配置」双入口 | `drawTpsLoadout() / setTpsGear() / setGear() / syncGear() / drawPauseMenu()` |
| 护甲减伤与消耗品 | 护甲每发抵挡 65% 伤害；`F` 血包、`G` 快速弹夹，容量 `2 + bag×2` | `hurtPlayer() / useMedkit() / useMag() / bagRoomLeft()` |

**上线**：提交 `978082b feat: 2x 高画质超采样、出击护甲/武器背包、50/50 补给点与空格开物资箱（含 PRD 与圆润化界面）` 已推 `origin/main`，GitHub Pages 在线版 `https://mq2014.github.io/gunfire-v2-main/index.html?v=20261220hq` 已核对含 `HUD_SCALE` / `setTpsGear` / `RENDER_SCALE` / `crateRoll` / `healFromPickup(100)`。官网与 WorkBuddy 分享版仍是独立部署，未同步。

回归结果：`cdp_quality_loot.mjs` 18/18、`cdp_full3d.mjs` 22/22、`cdp_rounded.mjs` 14/14、`cdp_spires.mjs` 11/11、`cdp_loadout_ads.mjs` 11/11，全部 0 个 JS 异常。新增 `freezeEnemies()` 调试开关与 `cdp_loadout_ads.mjs` 的同步帧推进，解决高画质下 headless 软渲染帧率对时序类断言的干扰。
