<div align="center">

<img src="https://raw.githubusercontent.com/mq2014/.github/main/profile/assets/nezha-banner-v4.jpg" width="100%" alt="六作巡游 · Q 版小哪吒" />

<sub>✦ <a href="https://github.com/mq2014">people 的作品集</a> · Q 版小哪吒六作巡游 · <a href="https://github.com/mq2014?tab=repositories">全部仓库</a> ✦</sub>

</div>

---

# 枪林弹雨 V2（3D 版）

一款网页射击对战游戏。前端以 Three.js 渲染 3D 战场，后端用 Cloudflare Pages Functions + D1 数据库提供账号、好友、在线状态与决斗邀请等真实联网能力。

> 作品仍在迭代中，仓库随开发进度同步。

## 3D 渲染层（本次改造）

战斗场景已由 2D Canvas 升级为 **Three.js 3D 渲染**，游戏逻辑（账号 / 好友 / 决斗 / 经济 / 关卡）完全不变。

- **双 Canvas 叠层**：底层 `gl` canvas 由 Three.js 绘制 3D 战场（立体地形、士兵、武器、子弹、粒子、旗帜、掉落物、视差远山）；上层原 `cv` canvas 透明覆盖，继续绘制 HUD、菜单与按钮命中。
- **零逻辑改动**：3D 层只读游戏状态（`player` / `enemies` / `tiles` 等），不修改任何数值；`update` / `step*` / 网络同步逻辑一行未动。
- **性能**：实体全部对象池化，地形用 `InstancedMesh` 按可见列更新，避免每帧 GC。
- **固定 3D**：横版战斗固定使用 3D 渲染（已移除 2D 模式与 F3 切换，进入即 3D）。仅当 WebGL 完全不可用时才兜底原始 2D。
- **文件**：`battle3d.js`（3D 渲染模块）、`vendor/three.min.js`（本地 Three.js r149，离线可用）。

## 3D 战术行动（越肩第三人称 TPS）

大厅菜单第一项「3D 战术行动（越肩视角）」进入，是一个**独立的越肩视角 3D 战场**，与横版战役并存、互不干扰：

- **双视角**：默认越肩第三人称（镜头在角色背后偏右，能看到士兵背影）；按 **T** 切到第一人称（镜头在眼睛位置，看不到自己身体），再按 T 切回。HUD 右上角显示当前视角
- **WASD 自由移动**：W/A/S/D 移动、Shift 疾跑；鼠标转视角（**向右移视角向右、向左移视角向左**），**增量驱动、停即停无惯性**；进入战斗即锁定指针、隐藏鼠标光标，可一直旋转不会撞到窗口边缘，只有按 **ESC** 暂停时才恢复光标（锁定失败时点击画面可再次锁定）
- **选枪**：3D 模式可选**全部 9 种枪械**（不受武器栏限制，新玩家也能换枪）；按 **1–9** 或滚动鼠标滚轮切换（枪型外观、镜筒高度与弹药各不相同）；右下角显示当前枪名与 `[当前/总数]`，ESC 暂停菜单也有「选择武器」入口
- **开镜**：右键开镜，视图模型的**镜筒（圆柱镜身+镜片+支架）架在枪管上方**，开镜时镜筒中心对准屏幕准星、枪身沉在镜子下方，FOV 收窄。**镜片为透明玻璃**（可透过镜片看清场景），**准心（十字线+中心红点）收在镜片圆形内部**，四周为柔和暗角、无遮挡黑环；左键腰射、右键+左键开镜射击、R 换弹
- **检视枪械**：**V** 快速翻转检视；**J** 经典检视三段动画（查看左侧 → 查看右侧 → 拉动枪栓），检视时禁止开火
- **写实港口场景**：PBR 材质、程序化贴图、软阴影、集装箱/木箱掩体、水面与远处港口剪影
- **命中与击杀**：射线从屏幕准心发出（瞄哪打哪），伤害沿用武器百分比设定，爆头双倍；命中后敌人全身泛红后仰、命中点迸出血花、HUD 显示红色 X 与伤害数字，击杀时 X 变金色并显示「击杀」，敌人倒地消失后持续补充；击杀得金币
- **敌人 AI**：巡逻追击、侧向移动、间歇射击，受击瞬间停顿
- **ESC 暂停**：打开暂停菜单并释放指针锁定、恢复鼠标光标，可用鼠标选择「继续游戏 / 选择武器 / 切换视角 / 重新开始 / 退出到大厅」，再按 ESC 继续；暂停时游戏完全冻结
- **独立备弹**：TPS 使用独立备弹，不影响横版战役的弹药数据
- **文件**：`tps3d.js`（独立 TPS 引擎，使用独立的 `#tpsgl` canvas，与横版 `#gl` 互不冲突）

## 玩法与系统

- **战役 / 竞技场**：主界面以「战役」为入口，含竞技场、任务等模块
- **军械与背包**：`gunimg/` 内置 7 类武器图（手枪、步枪、冲锋枪、狙击枪、霰弹枪、机枪、火箭筒），配合背包与商城
- **好友系统**：账号查找、发送/接受/拒绝好友申请、好友列表
- **决斗系统**：邀请、接受、拒绝、认输、观战、逐帧 tick，邀请状态落库
- **在线状态**：`presence` 表 + 接口记录在线情况
- **统计与后台**：全站/用户统计、封禁与黑名单

## 目录结构

```
index.html              游戏主体（单文件，内联 CSS/JS + 3D 桥接层）
battle3d.js             Three.js 3D 渲染模块（横版战场，只读游戏状态）
tps3d.js                越肩第三人称 TPS 引擎（独立 canvas）
vendor/three.min.js     本地 Three.js r149（离线可用）
functions/api/          Cloudflare Pages Functions，20 个路由接口
  _auth.js              共享鉴权：SHA-256 加盐密码 + 无状态签名 token
  login.js / register.js / profile.js / logout.js / me.js
  friends*.js / friend-*.js        好友
  duel-*.js                        决斗
  presence.js / stats*.js / users-lookup.js
  ban.js / blacklist.js            后台管理
schema.sql              D1 建表脚本（users / friends / presence / duel_invites / duel_rooms）
gunimg/                 武器图片资源
versions/               历史版本快照与回滚脚本
wrangler.toml           Cloudflare Pages 配置（含 D1 绑定）
```

## 本地运行

前端零构建，直接双击 `index.html` 即可打开。但**账号、好友、决斗需要后端**：

```bash
# 需要 Wrangler 与 Cloudflare 账号
wrangler d1 execute gunfire-db --file=schema.sql
wrangler pages dev .
```

`wrangler.toml` 里已配置 Pages 项目名 `gunfire-v2` 与 D1 绑定 `DB`。

## 技术栈

原生 HTML / CSS / JavaScript（无前端框架）+ **Three.js r149（3D 渲染）** + Cloudflare Pages Functions + D1(SQLite) + Web Crypto API。

## 本地运行 3D 版

3D 版依赖 ES 脚本加载，需通过 HTTP 打开（直接双击 `file://` 时浏览器会阻止 `battle3d.js` 加载，将自动回落到 2D）：

```bash
# 在项目目录任意静态服务器均可，例如
python -m http.server 8000
# 浏览器打开 http://localhost:8000/index.html
```

进入战斗即为固定 3D 渲染（无 2D 切换）。

## 迭代记录

2026-09-06 立项，到 10-11 期间经过多轮迭代：从纯前端玩法原型，逐步补上真实账号体系、D1 数据库、好友与决斗后端、竞技场与军械库、封禁与统计后台。`versions/` 保留了早期快照。

## 安全说明

见 [SECURITY.md](SECURITY.md)。本项目为演示作品，服务端含硬编码凭据，**请勿直接用于生产部署**。
