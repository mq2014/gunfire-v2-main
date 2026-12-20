/* ============================================================
 * tps3d.js — 枪林弹雨 V2 · 越肩第三人称（TPS）战斗模式
 *
 * 全游戏唯一的战斗引擎（2D 横版与 battle3d.js 已删除），复用 player 武器数据（bar/mag/reserve/hp）。
 * 透视相机越肩跟随，WASD 自由移动，鼠标转视角，右键开镜，左键开火。
 * 战斗画面由 #tpsgl 渲染，#cv 只叠加 HUD / 菜单；所有战斗入口统一调用 TPS3D.start()。
 * ============================================================ */
(function (global) {
  'use strict';

  var THREE = global.THREE;
  if (!THREE) {
    global.TPS3D = { ready: false, active: false, init: function () {}, start: function () {}, stop: function () {}, frame: function () {} };
    return;
  }

  var VW = 960, VH = 540;
  /* 画质档：3D 场景在 devicePixelRatio 之上再超采样 2×（最低 2×，最高 3× 防爆显存）。
   * 配合 index.html 的 HUD_SCALE=2，3D 与 2D 覆盖层都是 1920×1080 起步的真实像素。 */
  var RENDER_SCALE = 2, TEX_SIZE = 256, SHADOW_SIZE = 2048;
  var T = {
    quality: null,
    // 出击装备：护甲等级 / 剩余抵挡次数、武器背包等级 / 物资容量、消耗品（血包 / 快速弹夹）
    armor: 0, armorHp: 0, bagLv: 0, bagCap: 2, medkits: 0, mags: 0,
    crateMsg: '', crateMsgT: 0, crateNear: null, crateRoll: -1,
    testFreeze: false,           // 仅 _debug 使用：冻结敌人 AI / 增援，供自动化回归隔离射击干扰
    ready: false, active: false,
    renderer: null, scene: null, camera: null,
    canvas: null,
    player: { x: 0, z: 0, y: 0, vy: 0, onGround: true, yaw: 0, pitch: 0, hp: 1000, maxHp: 1000 },
    enemies: [], tracers: [], shells: [], pickups: [],   // pickups=击杀掉落的弹药包
    spires: [], spireSpawned: 0, spireRelocT: 0,        // 复活桩：3 座 / 累计增援 / 重部署计时
    // 出击任务：由大厅/商城选关、难度与模式入口传入，决定复活桩布置与敌方强度
    mission: { level: 0, diff: 0, fun: false, duel: false, label: '' },
    enemyDmg: 18, enemyHp: 100,
    keys: {}, mouseDown: false, ads: false, inspecting: 0, classicInspect: 0,
    lastMX: null, lastMY: null,   // 鼠标上次坐标（增量式转视角，停即停无惯性）
    // 鼠标增量按「帧」消费：事件只累积，渲染帧统一施加，避免一帧内事件数忽多忽少造成画面一顿一顿
    lookDX: 0, lookDY: 0,
    edgeX: 0, edgeY: 0, edgeT: 0, mouseMoveT: 0, edgeTick: false,   // 边缘续转：本帧有移动事件才转，转速按 dt 匀速
    camDistT: 1,                  // 相机防穿墙距离系数（平滑过渡，避免离散命中段跳变）
    paused: false, firstPerson: false, pauseBtns: [],
    dead: false, deadT: 0, deathBtns: [], hurtFlash: 0,   // 死亡结算 / 受伤红屏
    lean: 0, leanTarget: 0,      // Q/E 左右探头（平滑过渡）
    walkPhase: 0, moveAmt: 0,    // 行走动画相位与移动强度
    reloadT: 0, reloadTotal: 0, fireT: 0, recoil: 0, kick: 0,   // reloadTotal=换弹动画总时长
    kickSide: 0, flashT: 0,  // 水平偏转、枪口火焰计时（每把枪恢复速度不同）
    lastMoveT: 0,            // 最近一次真实 mousemove（用于验证「鼠标停下视角即停」）
    gunScale: 1,             // 当前枪模型的基准缩放（开火脉冲在其上叠加）
    ammo: 0, reserve: 180,   // TPS 独立备弹（不影响原战役弹药）
    weapon: 'rifle', viewGun: null, muzzle: null, bodyMesh: null,
    // 枪箱配件：stats=10 项属性汇总，parts=各槽配件；canted=X 侧瞄（需装镭射）
    stats: null, parts: {}, canted: false, cantedT: 0, adsBlend: 0,
    // 腰射：出厂精度百分比（不满）、准心目标距离、近/中/远三档
    hipPct: 34, hipDist: 0, hipTier: 2,
    laserBeam: null, laserDot: null, laserHit: null, laserJitter: { x: 0, y: 0 },
    loadout: [], slot: 0,    // 出击配装：最多 2 把（进图前在大厅选定），当前槽位
    magCache: {},            // 两把枪各自的弹匣 / 备弹，切枪不丢弹
    scopeY: 0.19,            // 镜筒中心相对枪组的高度（开镜对齐用）
    weaponTipT: 0, weaponTip: '',
    mats: {}, sceneObjs: [],
    obstacles: [], obstaclesOn: true, backdrop: null, ground: null, groundTile: 160 / 26,   // 无限场地 + 实体碰撞
    hitMark: 0, hitKill: 0, hitDmg: 0, hitDmgT: 0, killCount: 0, elapsed: 0,
    hitPart: 'body', hitBars: 4, hitDmgKill: false,   // 本次命中部位 / hitmarker 杠数（头 8 根，其余 4 根）
    bloods: [], bloodGeo: null,
    pointerLocked: false, lockWanted: false, blurred: false,
    // 指针锁定失败处理：连续被拒说明当前环境（内嵌预览/无头浏览器）不支持锁定
    lockFails: 0, lockBlocked: false, skipLockedMove: false, lockHintT: 0,
    spawnT: 0, maxEnemies: 18,
    dom: null,
    lastT: 0
  };

  function g(n) { return global[n]; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function rnd() { return Math.random(); }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  // 隐藏/显示鼠标光标：战斗时全页面隐藏，暂停/退出时恢复
  function cursor(hide) {
    var c = hide ? 'none' : '';
    try {
      document.documentElement.style.cursor = c;
      document.body.style.cursor = c;
      var ids = ['cv', 'stage', 'wrap', 'tpsgl'];
      for (var i = 0; i < ids.length; i++) {
        var el = document.getElementById(ids[i]);
        if (el) el.style.cursor = c;
      }
      if (T.canvas) T.canvas.style.cursor = c;
    } catch (e) {}
  }
  // 指针锁定：锁定后鼠标移动只产生增量，不再受窗口边界限制
  function requestLock() {
    if (!T.active || T.paused || T.dead || !T.canvas || document.pointerLockElement === T.canvas) return;
    // 连续被拒后不再做无意义的定时重试；用户再次点击/按键时才会重新尝试
    if (T.lockBlocked) return;
    T.lockWanted = true;
    try {
      // 元素必须可见且已完成布局；display:none 或未 reflow 时浏览器会静默拒绝锁定
      T.canvas.style.display = 'block';
      void T.canvas.offsetWidth;
      var p = T.canvas.requestPointerLock && T.canvas.requestPointerLock();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function releaseLock() {
    T.lockWanted = false;
    T.relockTries = 0;
    if (T.relockTimer) { clearTimeout(T.relockTimer); T.relockTimer = 0; }
    try {
      var ex = document.exitPointerLock && document.exitPointerLock();
      if (ex && ex.catch) ex.catch(function () {});
    } catch (e) {}
  }
  // 意外解锁后自动重锁：浏览器在 ESC 解锁后有冷却期，需延时重试
  function scheduleRelock() {
    if (T.relockTimer || T.lockBlocked || !T.active || T.paused || T.dead) return;
    var tries = T.relockTries || 0;
    if (tries > 6) return;   // 最多重试 6 次（约 6 秒），避免无限循环
    T.relockTimer = setTimeout(function () {
      T.relockTimer = 0;
      if (!T.active || T.paused || T.dead || document.pointerLockElement === T.canvas) return;
      T.relockTries = tries + 1;
      requestLock();
    }, 350 + tries * 250);
  }

  function mat(color, rough, metal) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.9 : rough, metalness: metal || 0 });
  }
  function box(w, h, d, m, x, y, z, parent) {
    var me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true;
    (parent || T.scene).add(me); return me;
  }
  function cyl(rTop, rBot, h, m, x, y, z, parent, axis) {
    var me = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 20), m);
    me.position.set(x, y, z);
    if (axis === 'x') me.rotation.z = Math.PI / 2;
    else if (axis === 'z') me.rotation.x = Math.PI / 2;
    me.castShadow = true; me.receiveShadow = true;
    (parent || T.scene).add(me); return me;
  }

  /* ---------- 圆润人物构件：圆角盒 + 椭球 ----------
   * 方块人（纯 BoxGeometry）在越肩镜头下会糊成一团硬边色块。
   * softBox 把 BoxGeometry 的顶点推到「圆角盒」表面并重算法线，得到柔和连续的高光；
   * ellipsoid 用缩放后的球体做头、肩、护膝等曲面。几何体按尺寸缓存：
   * 全场 18 个敌人共用同一批 geometry，材质仍每士兵独立（闪白反馈需要）。 */
  var ROUND_GEO = {}, ELL_GEO = {};
  function softGeo(w, h, d, r) {
    var key = [w, h, d, r].join('/');
    if (ROUND_GEO[key]) return ROUND_GEO[key];
    r = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
    var g = new THREE.BoxGeometry(w, h, d, 6, 6, 6);
    var p = g.attributes.position, hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
    for (var i = 0; i < p.count; i++) {
      var vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      var cx = Math.max(-hw, Math.min(hw, vx)), cy = Math.max(-hh, Math.min(hh, vy)), cz = Math.max(-hd, Math.min(hd, vz));
      var dx = vx - cx, dy = vy - cy, dz = vz - cz;
      var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      p.setXYZ(i, cx + dx / len * r, cy + dy / len * r, cz + dz / len * r);
    }
    g.computeVertexNormals();
    ROUND_GEO[key] = g;
    return g;
  }
  function softBox(w, h, d, m, x, y, z, parent, r, part) {
    var me = new THREE.Mesh(softGeo(w, h, d, r == null ? Math.min(w, h, d) * 0.28 : r), m);
    me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true;
    if (part) me.userData.part = part;
    (parent || T.scene).add(me); return me;
  }
  function ellipsoid(rx, ry, rz, m, x, y, z, parent, seg, part) {
    seg = seg || 20;
    if (!ELL_GEO[seg]) ELL_GEO[seg] = new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.75)));
    var me = new THREE.Mesh(ELL_GEO[seg], m);
    me.scale.set(rx, ry, rz);
    me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true;
    if (part) me.userData.part = part;
    (parent || T.scene).add(me); return me;
  }

  /* ---------- 无限场地 + 场景实体碰撞 ---------- */
  var PLAYER_R = 0.52;                 // 玩家碰撞半径
  function addObstacle(mesh, hw, hd, recycle) {
    var o = { mesh: mesh, x: mesh.position.x, z: mesh.position.z,
              rot: mesh.rotation.y, hw: hw, hd: hd, recycle: !!recycle };
    T.obstacles.push(o);
    return o;
  }
  function obstacleMeshes() {
    var a = [];
    for (var i = 0; i < T.obstacles.length; i++) a.push(T.obstacles[i].mesh);
    return a;
  }
  function syncObstacles() {
    for (var i = 0; i < T.obstacles.length; i++) T.obstacles[i].mesh.updateMatrixWorld(true);
  }
  // 圆形玩家 vs 旋转矩形：把玩家位置变换进障碍物局部坐标系再做 AABB 判定
  function collideAt(x, z, r) {
    if (!T.obstaclesOn) return null;
    r = r == null ? PLAYER_R : r;
    for (var i = 0; i < T.obstacles.length; i++) {
      var o = T.obstacles[i], dx = x - o.x, dz = z - o.z;
      var cr = Math.cos(o.rot), sr = Math.sin(o.rot);
      var lx = dx * cr + dz * sr;
      var lz = -dx * sr + dz * cr;
      if (Math.abs(lx) < o.hw + r && Math.abs(lz) < o.hd + r) return o;
    }
    return null;
  }
  // 圆 vs 旋转矩形：把重叠量沿最小穿透方向推出去，实现贴墙滑动，不会卡在墙角
  function resolveCollision(x, z, r) {
    if (!T.obstaclesOn) return { x: x, z: z };
    r = r == null ? PLAYER_R : r;
    for (var pass = 0; pass < 3; pass++) {
      var moved = false;
      for (var i = 0; i < T.obstacles.length; i++) {
        var o = T.obstacles[i], dx = x - o.x, dz = z - o.z;
        var cr = Math.cos(o.rot), sr = Math.sin(o.rot);
        var lx = dx * cr + dz * sr, lz = -dx * sr + dz * cr;
        var cX = clamp(lx, -o.hw, o.hw), cZ = clamp(lz, -o.hd, o.hd);
        var ox = lx - cX, oz = lz - cZ, d2 = ox * ox + oz * oz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) {
          var d = Math.sqrt(d2), k = (r - d) / d;
          lx += ox * k; lz += oz * k;
        } else {
          // 圆心落在矩形内部：沿较浅的一侧顶出去
          var penX = o.hw - Math.abs(lx), penZ = o.hd - Math.abs(lz);
          if (penX < penZ) lx = (lx >= 0 ? 1 : -1) * (o.hw + r);
          else lz = (lz >= 0 ? 1 : -1) * (o.hd + r);
        }
        x = o.x + lx * cr - lz * sr;
        z = o.z + lx * sr + lz * cr;
        moved = true;
      }
      if (!moved) break;
    }
    return { x: x, z: z };
  }
  // 视线 / 弹道是否被实体掩体挡住（子弹不能穿墙）
  function lineBlocked(from, to, wantPoint) {
    if (!T.obstaclesOn) return null;
    var dir = to.clone().sub(from), len = dir.length();
    if (len < 0.001) return null;
    dir.normalize();
    syncObstacles();
    var ray = new THREE.Raycaster(from, dir, 0, Math.max(0, len - 0.25));
    var hits = ray.intersectObjects(obstacleMeshes(), false);
    if (!hits.length) return null;
    return wantPoint ? hits[0].point : true;
  }
  // 地面与远景跟随玩家 → 无边界世界；掩体走远后回收到玩家附近 → 无限掩体
  function updateArena() {
    var px = T.player.x, pz = T.player.z;
    if (T.ground) {
      T.ground.position.set(px, 0, pz);
      if (T.mats.ground.map) T.mats.ground.map.offset.set(px / T.groundTile, -pz / T.groundTile);
    }
    if (T.backdrop) T.backdrop.position.set(px, 0, pz);
    for (var i = 0; i < T.obstacles.length; i++) {
      var o = T.obstacles[i];
      if (!o.recycle) continue;
      var dx = o.x - px, dz = o.z - pz;
      if (dx * dx + dz * dz > 120 * 120) {
        var a = rnd() * Math.PI * 2, d = 42 + rnd() * 48;
        o.x = px + Math.sin(a) * d; o.z = pz + Math.cos(a) * d;
        o.rot = rnd() * 0.6;
        o.mesh.position.set(o.x, o.mesh.position.y, o.z);
        o.mesh.rotation.y = o.rot;
        o.mesh.updateMatrixWorld(true);
      }
    }
  }

  /* ---------- 枪型配置：每把枪外形与后坐力都不同 ---------- */
  // recv=机匣尺寸  barrel=[半径,长度]  mag=[宽,高,厚,类型]  stock=枪托样式
  // rec 后坐力参数（每把枪独立，一眼能感觉到差别）：
  //   k     单发上抬强度      rise   枪身绕 X 上抬角度系数
  //   back  后坐位移          side   水平随机偏转
  //   rec   回正时间 ms（越大越"重"）  bloom  准星/散布累积
  //   spread 散布倍率         cam    镜头上抬系数
  //   flash 枪口火焰尺寸      tint   枪口火焰颜色
  var GUN_CFG = {
    pistol:  { recv:[0.14,0.16,0.50], barrel:[0.085,0.30], mag:null, grip:[0.11,0.28,0.13], stock:false, scope:[0.28,0.042], scale:0.66, scopeY:0.16, kind:'pistol', body:'#4c4f54',
               rec:{ k:0.20, rise:0.16, back:0.030, side:0.020, rec:110, bloom:0.06, spread:0.90, cam:0.012, flash:0.75, tint:'#ffd67a' } },
    smg:     { recv:[0.14,0.15,0.62], barrel:[0.07,0.40], mag:[0.09,0.34,0.13,'box'], grip:[0.11,0.22,0.12], stock:'fold', scope:[0.34,0.055], scale:0.92, scopeY:0.18, body:'#3a4048',
               rec:{ k:0.24, rise:0.19, back:0.038, side:0.055, rec:125, bloom:0.09, spread:1.20, cam:0.015, flash:0.85, tint:'#ffcf6a' } },
    rifle:   { recv:[0.16,0.16,0.90], barrel:[0.06,0.70], mag:[0.11,0.30,0.15,'box'], grip:[0.12,0.24,0.13], stock:'solid', scope:[0.46,0.085], scale:1.0, scopeY:0.19, body:'#3e4430',
               rec:{ k:0.42, rise:0.30, back:0.065, side:0.045, rec:170, bloom:0.10, spread:1.00, cam:0.026, flash:1.00, tint:'#ffc25a' } },
    shotgun: { recv:[0.17,0.17,0.78], barrel:[0.095,0.85], mag:[0.13,0.16,0.18,'box'], grip:[0.12,0.24,0.13], stock:'solid', scope:[0.44,0.078], scale:1.05, scopeY:0.19, pump:true, twin:true, body:'#5a3b22',
               rec:{ k:1.05, rise:0.62, back:0.170, side:0.100, rec:320, bloom:0.22, spread:1.45, cam:0.055, flash:1.70, tint:'#ff9a3c' } },
    mg:      { recv:[0.20,0.20,0.92], barrel:[0.078,0.88], mag:[0.24,0.34,0.24,'drum'], grip:[0.13,0.24,0.14], stock:'solid', scope:[0.50,0.095], scale:1.15, scopeY:0.21, bipod:true, body:'#2c3034',
               rec:{ k:0.34, rise:0.23, back:0.055, side:0.090, rec:135, bloom:0.13, spread:1.50, cam:0.020, flash:1.15, tint:'#ffc86a' } },
    sniper:  { recv:[0.15,0.16,0.88], barrel:[0.065,1.05], mag:[0.10,0.22,0.15,'box'], grip:[0.12,0.24,0.13], stock:'sniper', scope:[0.72,0.115], scale:1.3, scopeY:0.25, wood:true, body:'#5a3b22',
               rec:{ k:1.25, rise:0.78, back:0.210, side:0.020, rec:430, bloom:0.30, spread:0.50, cam:0.070, flash:1.90, tint:'#ffb04a' } },
    bounce:  { recv:[0.16,0.16,0.82], barrel:[0.08,0.66], mag:[0.11,0.32,0.15,'box'], grip:[0.12,0.24,0.13], stock:'solid', scope:[0.46,0.085], scale:1.0, scopeY:0.19, coil:true, body:'#284550',
               rec:{ k:0.30, rise:0.22, back:0.050, side:0.035, rec:200, bloom:0.08, spread:0.80, cam:0.018, flash:1.10, tint:'#68e4ee' } }
  };
  function gunRec() { return (GUN_CFG[T.weapon] || GUN_CFG.rifle).rec; }

  /* ---------- 枪箱配件：属性 / X 侧瞄 / 镭射 ---------- */
  function defaultStats() {
    return { ads:0, stab:0, hold:0, mob:0, reload:0, acc:0, dmg:0, range:0, hip:0, conceal:0,
             zoom:1, riser:0, laser:0, canted:0, laserColor:'#ff3b30', color:{}, parts:{} };
  }
  function refreshMods() {
    var f = g('gunModStats');
    T.stats = f ? f(T.weapon) : defaultStats();
    T.parts = T.stats.parts || {};
    if (T.viewGun) applyModVisuals();
    applyWorldGun();          // 枪箱配件同步到第三人称人物手上的那把枪
  }
  function modStat(k) { return (T.stats || defaultStats())[k] || 0; }
  function modMul(k, base) { return 1 + modStat(k) / base; }

  /* ---------- 腰射：出厂不满 + 近 / 中 / 远 三步散布 ----------
   * 不装配件时每把枪的腰射精度都只有出厂底子，堆满配件也封顶 88%（见 gunModStats 的 hipPct）。
   * 直接腰射（不开镜、不侧瞄）时，按准心所指目标的距离分三档逐级放大散布：
   * 近距贴脸能打中，中距开始飘，远距基本打不中人；开镜 / X 侧瞄走各自弹道，不受此影响。 */
  var HIP_TIERS = [
    { max: 12,       mul: 1.0, n: '近距', c: '#a8d8a0' },
    { max: 26,       mul: 2.2, n: '中距', c: '#e0c060' },
    { max: Infinity, mul: 4.2, n: '远距', c: '#e0805a' }
  ];
  function hipAccuracy() {
    var s = T.stats;
    if (s && typeof s.hipPct === 'number') return s.hipPct;   // 单一数据源：index.html 的 gunModStats
    return clamp(Math.round(34 + modStat('hip')), 8, 88);
  }
  function hipTierOf(d) {
    return d <= HIP_TIERS[0].max ? 0 : (d <= HIP_TIERS[1].max ? 1 : 2);
  }
  // 精度越高散布越小；再乘上距离档位倍率
  function hipSpreadMul(tier) {
    return (1.45 - hipAccuracy() / 100 * 1.05) * HIP_TIERS[tier].mul;
  }
  // 用准心方向的探测射线取目标距离；没瞄到东西时退回最近敌人的距离
  function aimTargetDistance(origin, dir, targets, blockers, maxD) {
    var hits = new THREE.Raycaster(origin, dir, 0, maxD).intersectObjects(targets.concat(blockers), true);
    if (hits.length) return hits[0].distance;
    var best = maxD;
    for (var i = 0; i < T.enemies.length; i++) {
      if (T.enemies[i].dead) continue;
      var d = origin.distanceTo(T.enemies[i].mesh.position);
      if (d < best) best = d;
    }
    return best;
  }
  // 每帧刷新一次，供 HUD 显示当前腰射档位（fire() 里会用实际弹道方向重算一次）
  function updateHipState() {
    if (!T.camera) return 2;
    var origin = new THREE.Vector3(); T.camera.getWorldPosition(origin);
    var dir = new THREE.Vector3(); T.camera.getWorldDirection(dir); dir.normalize();
    var targets = [];
    for (var i = 0; i < T.enemies.length; i++) if (!T.enemies[i].dead) targets.push(T.enemies[i].mesh);
    var blockers = T.obstaclesOn ? obstacleMeshes() : [];
    if (blockers.length) syncObstacles();
    T.hipPct = hipAccuracy();
    T.hipDist = aimTargetDistance(origin, dir, targets, blockers,
                                  (weaponDef().range || 600) * modMul('range', 150));
    T.hipTier = hipTierOf(T.hipDist);
    return T.hipTier;
  }

  // 侧瞄方向 = 屏幕中心 + 抖动；「据枪稳定性」越高，镭射点抖得越小
  function laserAimDir() {
    var d = new THREE.Vector3(); T.camera.getWorldDirection(d); d.normalize();
    var wob = (1 - clamp(modStat('hold') / 100, 0, 0.9)) * (0.0016 + T.moveAmt * 0.0035);
    wob *= 0.25 + 0.75 * T.cantedT;
    var t = T.elapsed / 1000;
    var jx = Math.sin(t * 7.3) * wob, jy = Math.cos(t * 5.1) * wob * 0.8;
    T.laserJitter.x = jx; T.laserJitter.y = jy;
    d.x += jx; d.y += jy;
    return d.normalize();
  }
  function toggleCanted() {
    if (T.reloadT > 0 || T.inspecting > 0 || T.classicInspect > 0) return;
    if (g('gunModStats')) refreshMods();
    else { T.stats = defaultStats(); T.parts = {}; }
    if (!modStat('laser')) {
      T.weaponTip = '需要先在「枪箱」装备镭射'; T.weaponTipT = 1900;
      return;
    }
    T.canted = !T.canted;
    if (T.canted) T.ads = false;
    T.weaponTip = T.canted ? 'X 侧瞄 · 镭射瞄准' : '恢复常规据枪';
    T.weaponTipT = 1300;
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
  }
  // 世界空间镭射：光束挂在 scene 下，起点是人物手上枪的镭射模块，终点是真实命中点。
  // 第三人称侧瞄不再显示怼脸的视图枪，光束仍要「从枪上射出去」。
  function ensureWorldLaser() {
    if (T.worldLaser || !T.scene) return;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    var beam = new THREE.Line(g, new THREE.LineBasicMaterial({
      color: '#ff3b30', transparent: true, opacity: 0.9, depthTest: false
    }));
    beam.frustumCulled = false; beam.visible = false; T.scene.add(beam);
    var dot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#ff3b30', depthTest: false }));
    dot.visible = false; T.scene.add(dot);
    T.worldLaser = { beam: beam, dot: dot };
  }
  // 每帧把镭射光束从枪侧镭射模块连到真实命中点（敌人 / 掩体 / 地面）
  function updateLaser() {
    var ud = T.viewGun && T.viewGun.userData;
    if (!ud || !ud.laserBeam) return;
    var on = T.canted && modStat('laser') > 0 && !T.paused && !T.dead;
    var worldOn = on && !!T.bodyMesh && T.bodyMesh.visible && !T.firstPerson;
    ud.laserBeam.visible = on; ud.laserDot.visible = on;
    if (ud.modParts && ud.modParts.laser) ud.modParts.laser.visible = modStat('laser') > 0;
    ensureWorldLaser();
    T.worldLaser.beam.visible = worldOn; T.worldLaser.dot.visible = worldOn;
    if (!on) { T.laserHit = null; return; }
    var dir = laserAimDir();
    var origin = new THREE.Vector3(); T.camera.getWorldPosition(origin);
    var reach = (weaponDef().range || 600) * modMul('range', 150);
    var targets = [];
    for (var i = 0; i < T.enemies.length; i++) if (!T.enemies[i].dead) targets.push(T.enemies[i].mesh);
    var blockers = T.obstaclesOn ? obstacleMeshes() : [];
    if (blockers.length) syncObstacles();
    var ray = new THREE.Raycaster(origin, dir, 0, reach);
    var hits = ray.intersectObjects(targets.concat(blockers), true);
    var end = origin.clone().add(dir.clone().multiplyScalar(reach));
    if (hits.length) end = hits[0].point;
    else if (dir.y < -0.001) {
      var gt = -origin.y / dir.y;
      if (gt > 0 && gt < reach) end = origin.clone().add(dir.clone().multiplyScalar(gt));
    }
    T.laserHit = [ +end.x.toFixed(2), +end.y.toFixed(2), +end.z.toFixed(2) ];
    T.camera.updateMatrixWorld(true);
    // 视图枪局部光束：视图枪隐藏时仅保留状态，供调试与回归脚本读取
    var local = T.viewGun.worldToLocal(end.clone());
    var start = ud.laserOrigin.position;
    var pos = ud.laserBeam.geometry.attributes.position;
    pos.setXYZ(0, start.x, start.y, start.z);
    pos.setXYZ(1, local.x, local.y, local.z);
    pos.needsUpdate = true;
    ud.laserDot.position.copy(local);
    // 可见的世界光束：从人物手上的镭射模块射向命中点
    if (worldOn) {
      var wg = T.bodyMesh.userData.worldGun;
      T.bodyMesh.updateMatrixWorld(true);
      var src = (wg && (wg.userData.laserOrigin || wg.userData.muzzle)) || T.camera;
      var startW = new THREE.Vector3(); src.getWorldPosition(startW);
      var wp = T.worldLaser.beam.geometry.attributes.position;
      wp.setXYZ(0, startW.x, startW.y, startW.z);
      wp.setXYZ(1, end.x, end.y, end.z);
      wp.needsUpdate = true;
      T.worldLaser.dot.position.copy(end);
    }
  }
  function noiseTex(base, seed, kind) {
    // 画质档：程序化贴图 128 → 256，噪点密度按面积同步放大，纹理不再糊成马赛克
    var S = TEX_SIZE;
    var c = document.createElement('canvas'); c.width = c.height = S;
    var x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, S, S);
    var r = (function (s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })(seed || 7);
    var dens = Math.round(2200 * S * S / (128 * 128));
    for (var i = 0; i < dens; i++) {
      var a = r() * 0.14;
      x.fillStyle = r() > 0.5 ? 'rgba(255,255,255,' + a.toFixed(3) + ')' : 'rgba(0,0,0,' + a.toFixed(3) + ')';
      x.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
    }
    if (kind === 'concrete') {
      for (var j = 0; j * 15 < S; j++) {
        x.strokeStyle = 'rgba(0,0,0,' + (0.05 + r() * 0.09).toFixed(3) + ')'; x.lineWidth = 1;
        x.beginPath(); x.moveTo(0, j * 15); x.lineTo(S, j * 15 + (r() - 0.5) * 6); x.stroke();
      }
      for (var k = 0; k * 30 < S; k++) {
        x.strokeStyle = 'rgba(0,0,0,0.07)'; x.lineWidth = 1;
        x.beginPath(); x.moveTo(k * 30, 0); x.lineTo(k * 30, S); x.stroke();
      }
    } else if (kind === 'container') {
      for (var q = 0; q * 7 < S; q++) {
        x.fillStyle = 'rgba(0,0,0,' + (0.06 + r() * 0.12).toFixed(3) + ')';
        x.fillRect(q * 7, 0, 2, S);
      }
      for (var w = 0; w * 34 + 2 < S; w++) { x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(0, w * 34 + 2, S, 1); }
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
    t.anisotropy = T.quality ? T.quality.anisotropy : 1;   // 斜视角地面/集装箱更清晰
    return t;
  }

  /* ---------- 初始化 ---------- */
  function init() {
    if (T.ready) return;
    VW = g('VW') || 960; VH = g('VH') || 540;
    var canvas = document.getElementById('tpsgl');
    if (!canvas) return;
    T.canvas = canvas;

    T.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    var pr = Math.min(3, Math.max(2, (global.devicePixelRatio || 1) * RENDER_SCALE));
    T.renderer.setPixelRatio(pr);
    T.renderer.setSize(VW, VH, false);
    T.quality = {
      pixelRatio: pr, hudScale: (g('HUD_SCALE') || 2),
      buffer: [Math.round(VW * pr), Math.round(VH * pr)],
      hudBuffer: [VW * (g('HUD_SCALE') || 2), VH * (g('HUD_SCALE') || 2)],
      shadow: SHADOW_SIZE, tex: TEX_SIZE, anisotropy: Math.min(8, T.renderer.capabilities.getMaxAnisotropy())
    };
    T.renderer.shadowMap.enabled = true;
    T.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputEncoding' in T.renderer) T.renderer.outputEncoding = THREE.sRGBEncoding;
    if ('toneMapping' in T.renderer) { T.renderer.toneMapping = THREE.ACESFilmicToneMapping; T.renderer.toneMappingExposure = 1.05; }

    T.scene = new THREE.Scene();
    T.scene.background = new THREE.Color('#8fb0c4');
    T.scene.fog = new THREE.Fog('#8fb0c4', 60, 240);
    T.camera = new THREE.PerspectiveCamera(72, VW / VH, 0.1, 800);

    T.scene.add(new THREE.HemisphereLight(0xdfeef8, 0x4a4a38, 1.0));
    var key = new THREE.DirectionalLight(0xfff0d4, 1.25);
    key.position.set(-40, 90, 60); key.castShadow = true;
    key.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    key.shadow.camera.left = -80; key.shadow.camera.right = 80;
    key.shadow.camera.top = 80; key.shadow.camera.bottom = -80;
    key.shadow.camera.near = 1; key.shadow.camera.far = 320;
    key.shadow.bias = -0.0015;
    T.scene.add(key); T.scene.add(key.target);
    T.keyLight = key;

    buildArena();

    // 手持武器（视图模型，挂在相机上）
    T.viewGun = makeViewModel();
    T.camera.add(T.viewGun);
    T.scene.add(T.camera);

    // 玩家身体（越肩视角能看到背影；手上那把枪按枪箱配件建模）
    T.bodyMesh = makeSoldier('#7a8258', true);
    T.scene.add(T.bodyMesh);

    T.ready = true;
    bindInput();
  }

  /* ---------- 港口码头场景 ---------- */
  function buildArena() {
    var groundTex = noiseTex('#57564d', 11, 'concrete');
    groundTex.repeat.set(26, 26);
    T.mats.ground = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.97, color: '#b8b6ac' });
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), T.mats.ground);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    T.scene.add(ground);
    T.ground = ground;
    T.groundTile = 160 / 26;   // 一块贴图的实际边长，用于跟随玩家时锁定纹理

    // 远景组（水面 / 港口剪影 / 天空）随玩家平移，形成无限地平线
    T.backdrop = new THREE.Group(); T.scene.add(T.backdrop);

    // 水面（南侧）
    var seaTex = noiseTex('#365861', 23, 'water');
    seaTex.repeat.set(12, 4);
    T.mats.sea = new THREE.MeshStandardMaterial({ map: seaTex, roughness: 0.35, metalness: 0.25, color: '#7fa0a8' });
    var sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 90), T.mats.sea);
    sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.6, -95);
    T.backdrop.add(sea);
    T.sea = sea;

    // 防波堤（码头边）：属于远景边界，随玩家无限延展，不作为硬墙挡住前進
    // 真正的实体掩体是下面的集装箱与木箱（可绕行、可挡子弹）
    T.mats.wall = mat('#8a8578', 0.96);
    box(160, 2.4, 3, T.mats.wall, 0, 1.2, -49, T.backdrop);

    // 集装箱掩体
    var cTex = noiseTex('#6a7050', 31, 'container');
    T.mats.container = new THREE.MeshStandardMaterial({ map: cTex, roughness: 0.86, metalness: 0.2 });
    var contColors = ['#7a8050', '#5a6a74', '#8a5a3a', '#6a6250', '#4a6a64'];
    var contPos = [
      [-16, -28, 0], [10, -34, 1], [26, -12, 2], [-26, -8, 3],
      [2, -8, 4], [34, -30, 0], [-36, -34, 2], [18, 18, 1]
    ];
    for (var i = 0; i < contPos.length; i++) {
      var p = contPos[i];
      var m = T.mats.container.clone();
      m.color.set(contColors[p[2]]);
      m.map = cTex.clone(); m.map.needsUpdate = true;
      var c = box(11, 4.4, 4.6, m, p[0], 2.2, p[1]);
      c.rotation.y = (i % 3 - 1) * 0.06;
      T.sceneObjs.push(c);
      addObstacle(c, 5.5, 2.3, true);   // 集装箱：实体，走远后回收到玩家附近
    }

    // 木箱掩体
    var woodTex = noiseTex('#8a6a42', 41, 'crate');
    T.mats.wood = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.9 });
    var cratePos = [[-8, -18], [14, -22], [-20, 12], [28, 8], [4, 26], [-2, -40]];
    for (var j = 0; j < cratePos.length; j++) {
      var cr = box(3.2, 3.2, 3.2, T.mats.wood, cratePos[j][0], 1.6, cratePos[j][1]);
      cr.rotation.y = rnd() * 0.6;
      T.sceneObjs.push(cr);
      addObstacle(cr, 1.6, 1.6, true);   // 木箱：实体
    }

    // 栏杆（码头边缘）：同属无限延展的远景边界
    var metalM = mat('#5a6068', 0.5, 0.65);
    for (var x = -70; x <= 70; x += 6) box(0.3, 2.2, 0.3, metalM, x, 2.6, -47.5, T.backdrop);
    box(150, 0.25, 0.25, metalM, 0, 3.6, -47.5, T.backdrop);

    // 远处港口剪影
    var silM = new THREE.MeshBasicMaterial({ color: '#5a7078', fog: true });
    for (var b = 0; b < 22; b++) {
      var bx = -140 + b * 13, bw = 7 + rnd() * 8, bh = 3 + rnd() * 12;
      box(bw, bh, 2, silM, bx, bh / 2, -120 - rnd() * 20, T.backdrop);
      if (b % 4 === 0) {
        box(0.6, bh + 14, 0.6, silM, bx, (bh + 14) / 2, -118, T.backdrop);
        box(16, 0.6, 0.6, silM, bx + 7, bh + 12, -118, T.backdrop);
      }
    }

    // 天空穹顶渐变
    var skyGeo = new THREE.SphereGeometry(400, 24, 16);
    var skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color('#5f8fb8') }, bottom: { value: new THREE.Color('#c4d6d8') } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp((normalize(vP).y+0.15)/0.9,0.0,1.0); gl_FragColor = vec4(mix(bottom,top,h),1.0); }'
    });
    T.backdrop.add(new THREE.Mesh(skyGeo, skyMat));
    syncObstacles();
  }

  /* ---------- 圆润写实士兵（玩家 / 敌人共用） ----------
   * 旧版是清一色 BoxGeometry 拼的方块人，越肩镜头下硬边色块糊在一起，看不出脸和身形。
   * 现在用圆角盒 + 椭球分层塑造：圆肩窄腰、护膝护肘、战术背心与弹匣袋、
   * 头盔盔檐、护目镜与下半脸面罩，轮廓与五官一眼可辨。
   * 兼容性：legL/legR/armL/armR/gunPivot 分组与坐标不变，行走 / 换弹动画照常；
   * 每个可见网格显式标 userData.part，三段部位伤害不依赖命中盒兜底；
   * 不可见命中盒保持原尺寸，射线判定与既有回归用例不变。 */
  function makeSoldier(col, isPlayer) {
    var grp = new THREE.Group();
    var cloth = mat(col || '#6f7a4a', 0.92);
    var clothShade = mat(new THREE.Color(col || '#6f7a4a').multiplyScalar(0.74), 0.94);
    var vest = mat('#3c4530', 0.9);
    var vestHi = mat('#5b6647', 0.86);
    var helm = mat('#414a38', 0.8, 0.12);
    var helmHi = mat('#5c684c', 0.78, 0.12);
    var skin = mat('#c9a882', 0.92);
    var dark = mat('#1e241c', 0.95);
    var glass = mat('#1e2a2c', 0.3, 0.35);
    var metal = mat('#23272b', 0.5, 0.7);
    var boot = mat('#181a17', 0.96);

    // 双腿：圆角裤腿 + 护膝 + 靴口，走动时不再是一根方形柱子
    var legL = new THREE.Group(), legR = new THREE.Group();
    legL.position.set(-0.16, 0.62, 0); legR.position.set(0.16, 0.62, 0); grp.add(legL, legR);
    legL.userData.part = 'limb'; legR.userData.part = 'limb';   // 腿 = 四肢（最低伤害）
    var legs = [legL, legR];
    for (var li = 0; li < 2; li++) {
      var L = legs[li];
      softBox(0.22, 0.62, 0.26, cloth, 0, -0.31, 0, L, 0.10, 'limb');
      ellipsoid(0.125, 0.10, 0.135, vestHi, 0, -0.33, 0.075, L, 14, 'limb');
      softBox(0.24, 0.06, 0.30, dark, 0, -0.56, 0.03, L, 0.025, 'limb');
      softBox(0.26, 0.14, 0.36, boot, 0, -0.66, 0.05, L, 0.05, 'limb');
    }

    // 躯干：制服底 + 腰带 + 战术背心 + 弹匣袋 + 背包肩带，分层配色避免糊成一坨
    softBox(0.62, 0.70, 0.42, cloth, 0, 0.95, 0, grp, 0.16, 'body');
    softBox(0.60, 0.13, 0.44, dark, 0, 0.68, 0, grp, 0.05, 'body');
    softBox(0.66, 0.54, 0.50, vest, 0, 0.97, 0.04, grp, 0.13, 'body');
    softBox(0.44, 0.08, 0.44, clothShade, 0, 1.28, 0.02, grp, 0.04, 'body');
    for (var v = -1; v <= 1; v++) {
      softBox(0.16, 0.20, 0.10, vestHi, v * 0.2, 0.87, 0.30, grp, 0.04, 'body');
      softBox(0.12, 0.03, 0.02, dark, v * 0.2, 0.96, 0.355, grp, 0.012, 'body');
    }
    softBox(0.48, 0.58, 0.26, dark, 0, 1.0, -0.32, grp, 0.10, 'body');   // 背包
    softBox(0.44, 0.10, 0.28, vest, 0, 1.26, -0.32, grp, 0.04, 'body');
    softBox(0.10, 0.56, 0.08, dark, -0.24, 1.0, 0.28, grp, 0.04, 'body');
    softBox(0.10, 0.56, 0.08, dark, 0.24, 1.0, 0.28, grp, 0.04, 'body');
    ellipsoid(0.20, 0.075, 0.19, vest, 0, 1.36, 0, grp, 14, 'body');    // 领口

    // 手臂：圆肩 + 圆角袖 + 护肘 + 手套
    var armL = new THREE.Group(), armR = new THREE.Group();
    armL.position.set(-0.35, 1.24, 0.04); armR.position.set(0.35, 1.24, 0.04); grp.add(armL, armR);
    armL.userData.part = 'limb'; armR.userData.part = 'limb';   // 手臂 = 四肢
    var arms = [armL, armR];
    for (var ai = 0; ai < 2; ai++) {
      var A = arms[ai];
      ellipsoid(0.16, 0.15, 0.16, cloth, 0, 0, 0, A, 14, 'limb');
      softBox(0.18, 0.40, 0.20, cloth, 0, -0.20, 0, A, 0.08, 'limb');
      ellipsoid(0.11, 0.09, 0.11, vestHi, 0, -0.34, 0.02, A, 12, 'limb');
      softBox(0.20, 0.14, 0.22, dark, 0, -0.42, 0.06, A, 0.06, 'limb');
    }

    // 头部：椭球头型 + 面罩 + 护目镜（框 / 镜片）+ 耳罩 + 圆盔与盔檐，脸不再是一块方色
    cyl(0.10, 0.11, 0.16, skin, 0, 1.43, 0.02, grp).userData.part = 'body';   // 脖子
    ellipsoid(0.205, 0.235, 0.195, skin, 0, 1.62, 0.02, grp, 20, 'head');
    softBox(0.34, 0.13, 0.29, dark, 0, 1.505, 0.05, grp, 0.06, 'head');     // 下半脸面罩
    softBox(0.40, 0.12, 0.10, dark, 0, 1.66, 0.20, grp, 0.05, 'head');      // 护目镜框
    softBox(0.34, 0.075, 0.03, glass, 0, 1.66, 0.255, grp, 0.03, 'head');   // 镜片
    ellipsoid(0.055, 0.10, 0.09, helm, -0.205, 1.62, 0, grp, 12, 'head');
    ellipsoid(0.055, 0.10, 0.09, helm, 0.205, 1.62, 0, grp, 12, 'head');
    var helmet = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), helm);
    helmet.position.set(0, 1.76, 0.02); helmet.castShadow = true; helmet.userData.part = 'head'; grp.add(helmet);
    softBox(0.50, 0.05, 0.42, helmHi, 0, 1.72, 0.06, grp, 0.024, 'head');   // 盔檐
    softBox(0.075, 0.05, 0.40, helmHi, 0, 1.99, 0.02, grp, 0.024, 'head');  // 盔顶脊

    var gunPivot = new THREE.Group(); gunPivot.position.set(0, 1.26, 0.38); grp.add(gunPivot);
    gunPivot.userData.part = 'limb';
    var worldGun = null;
    if (isPlayer) {
      // 玩家：越肩第三人称看到的唯一一把枪，就长在人物手上（枪箱配件同步到这把枪）
      gunPivot.rotation.y = 0.26;                 // 枪口略朝人物前方，从右肩看能看清枪身侧面与配件
      worldGun = makeWorldGun();
      gunPivot.add(worldGun);
    } else {
      softBox(0.82, 0.16, 0.15, metal, 0.35, 0, 0, gunPivot, 0.055, 'limb');
      cyl(0.035, 0.035, 0.28, metal, 0.82, 0.02, 0, gunPivot, 'x').userData.part = 'limb';
      softBox(0.14, 0.22, 0.11, dark, 0.3, -0.16, 0, gunPivot, 0.05, 'limb');
    }

    // 三段部位命中盒：躯干（中等）/ 头（最高）/ 四肢（最低）
    // 不写颜色不写深度，画面不可见；躯干盒顶端止于颈部 1.40，避免抢掉爆头判定
    var hitMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    var torsoHit = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.66, 0.54), hitMat);
    torsoHit.position.set(0, 1.07, 0); torsoHit.userData.part = 'body'; grp.add(torsoHit);
    var headHit = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.50), hitMat);
    headHit.position.set(0, 1.63, 0.02); headHit.userData.part = 'head'; grp.add(headHit);
    for (var si = -1; si <= 1; si += 2) {
      var legHit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.72, 0.50), hitMat);
      legHit.position.set(si * 0.17, 0.36, 0); legHit.userData.part = 'limb'; grp.add(legHit);
      // 手臂盒前缘比躯干盒更靠前，正面射击能稳定打到四肢
      var armHit = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.60, 0.52), hitMat);
      armHit.position.set(si * 0.44, 1.10, 0.10); armHit.userData.part = 'limb'; grp.add(armHit);
    }

    var flashMats = [];
    grp.traverse(function (o) {
      if (o.isMesh && o.material && o.material.isMeshStandardMaterial && flashMats.indexOf(o.material) < 0) flashMats.push(o.material);
    });
    grp.userData = {
      part: 'body',   // 兜底：未单独标记的模型部件一律算躯干
      cloth: cloth, helm: helm, legL: legL, legR: legR, gunPivot: gunPivot,
      armL: armL, armR: armR, flashMats: flashMats,
      isPlayer: !!isPlayer, worldGun: worldGun
    };
    return grp;
  }

  /* ---------- 第三人称人物手上的枪：7 个改枪位都要看得见 ----------
   * 越肩视角常态只显示 3D 人物，不再往镜头前挂一把怼脸的手持枪，
   * 所以枪箱里换的倍镜 / 枪管 / 后托 / 握把 / 增高架 / 镭射必须落到这把枪上。
   * 装 8 倍镜进图就是一支又长又粗的大物镜瞄准镜，开镜也按 8 倍缩视野。 */
  function makeWorldGun() {
    var grp = new THREE.Group();
    var cfg = GUN_CFG[T.weapon] || GUN_CFG.rifle;
    var S = T.stats || defaultStats(), P = T.parts || {};
    var part = function (k) { return P[k] || { m: 0, a: {} }; };
    var metal = mat(cfg.body || '#26292d', 0.5, 0.6);
    var dark = mat('#191d20', 0.85, 0.15);
    var wood = mat('#5a3b22', 0.85, 0.05);
    var glassMat = new THREE.MeshBasicMaterial({
      color: '#8fc4cc', transparent: true, opacity: 0.38, side: THREE.DoubleSide
    });

    // 主轴沿 +X：机匣居中、枪管向前、枪托向后，越肩视角能看清整枪侧面
    var recvL = 0.30 + cfg.recv[2] * 0.10;
    box(recvL, 0.13, 0.12, metal, 0.12, 0, 0, grp);
    box(recvL * 0.6, 0.06, 0.13, dark, 0.12, 0.085, 0, grp);

    // 枪管：长度 / 粗细按枪型 + 枪管配件变化
    var bar = part('barrel'), bm = bar.m || 0;
    var barLen = 0.24 + (cfg.barrel ? cfg.barrel[1] : 0.5) * 0.34 + [0, -0.10, 0.12, 0.06, 0.02, 0.09][bm];
    var barR = (cfg.barrel ? cfg.barrel[0] : 0.07) * 0.85 + (bm === 5 ? 0.02 : 0);
    var barX = 0.12 + recvL / 2 + barLen / 2;
    cyl(barR, barR, barLen, mat(bar.c || '#2a2e32', 0.45, 0.7), barX, 0.01, 0, grp, 'x');
    var muzzleX = 0.12 + recvL / 2 + barLen;
    // 枪口装置：消音器粗长、消焰器短粗、重型加厚
    if (bm === 3) cyl(barR * 1.7, barR * 1.7, 0.16, mat('#191d20', 0.7, 0.4), muzzleX + 0.06, 0.01, 0, grp, 'x');
    else if (bm === 5) cyl(barR * 1.5, barR * 1.5, 0.10, mat('#3c4148', 0.5, 0.6), muzzleX + 0.03, 0.01, 0, grp, 'x');
    else cyl(barR * 1.3, barR * 1.3, 0.05, dark, muzzleX + 0.01, 0.01, 0, grp, 'x');

    // 弹匣 / 弹鼓
    if (cfg.mag) {
      if (cfg.mag[3] === 'drum') cyl(0.11, 0.11, 0.09, dark, 0.12, -0.13, 0, grp, 'z');
      else box(0.09, 0.20, 0.09, dark, 0.10, -0.16, 0, grp).rotation.z = -0.12;
    }
    // 后握把：型号改变长短与倾角
    var rear = part('rear');
    box(0.075, 0.18 + (rear.m || 0) * 0.012, 0.08, dark, 0.02, -0.15, 0, grp).rotation.z = -0.10 - (rear.m || 0) * 0.035;
    // 后托：装「无托」时整段不出现
    var stk = part('stock');
    if ((stk.m || 0) !== 5) {
      var stkMat = cfg.stock === 'sniper' ? wood : (cfg.stock === 'fold' ? metal : dark);
      box(0.22 + (stk.m || 0) * 0.012, 0.10, 0.09, stkMat, -0.13, -0.015, 0, grp);
      box(0.05, 0.15, 0.10, dark, -0.25, -0.04, 0, grp);
    }
    // 前握把 / 两脚架
    var fore = part('fore');
    if (fore.m) {
      if (fore.m === 4) {
        box(0.03, 0.20, 0.03, dark, barX - 0.06, -0.16, 0.08, grp).rotation.z = 0.32;
        box(0.03, 0.20, 0.03, dark, barX - 0.06, -0.16, -0.08, grp).rotation.z = -0.32;
      } else {
        box(0.07, 0.14, 0.07, dark, barX - 0.05, -0.12, 0, grp).rotation.z =
          fore.m === 2 ? 0.35 : fore.m === 3 ? -0.20 : 0;
      }
    }

    // ===== 倍镜：倍率决定镜筒长度与物镜口径 =====
    var zoom = Math.max(1, S.zoom || 1), riser = S.riser || 0;
    // 镜筒压在机匣上方、低于头盔；增高架只小幅抬高，避免从背后看像头顶横着一根管子
    var scopeY = 0.085 + riser * 0.8 + (zoom > 2 ? 0.010 : 0);
    var scope = new THREE.Group(); scope.position.set(0.10, scopeY, 0); grp.add(scope);
    var tubeLen, tubeR;
    if (zoom <= 1) { tubeLen = 0.10; tubeR = 0.020; }
    else if (zoom < 3) { tubeLen = 0.14; tubeR = 0.030; }
    else { tubeLen = 0.18 + zoom * 0.022; tubeR = 0.028 + zoom * 0.0042; }
    if (zoom <= 1) {
      // 机械瞄具 / 红点：小方座 + 一片玻璃，不做长镜筒
      box(0.09, 0.045, 0.055, dark, 0, 0, 0, scope);
      box(0.012, 0.055, 0.045, glassMat, 0.05, 0.02, 0, scope);
    } else {
      cyl(tubeR, tubeR, tubeLen, dark, 0, 0, 0, scope, 'x');
      // 前端大物镜：6 倍以上明显张开喇叭口
      cyl(tubeR * (zoom >= 6 ? 1.55 : 1.25), tubeR, 0.055, dark, tubeLen / 2 + 0.025, 0, 0, scope, 'x');
      cyl(tubeR * 0.82, tubeR * 0.82, 0.006, glassMat, tubeLen / 2 + 0.053, 0, 0, scope, 'x');
      cyl(tubeR * 0.78, tubeR * 0.78, 0.006, glassMat, -tubeLen / 2 - 0.002, 0, 0, scope, 'x');
      cyl(0.020, 0.020, 0.035, metal, 0, tubeR + 0.016, 0, scope);   // 调节旋钮
      box(0.05, scopeY - 0.06, 0.05, dark, -0.04, -(scopeY - 0.06) / 2, 0, scope);
      box(0.05, scopeY - 0.06, 0.05, dark, 0.05, -(scopeY - 0.06) / 2, 0, scope);
    }
    // 增高架
    var rs = part('riser');
    if (rs.m) box(0.13, riser * 1.4 + 0.02, 0.07, mat('#3a4148', 0.6, 0.4), 0.10, 0.06 + riser * 0.4, 0, grp);
    // 镭射模块：装了才长出来，镜片颜色跟配件一致
    var ls = part('laser');
    if (ls.m) {
      box(0.10, 0.065, 0.055, mat('#1e2226', 0.7, 0.3), barX - 0.02, 0.02, 0.095, grp);
      var lens = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6),
        new THREE.MeshBasicMaterial({ color: S.laserColor || '#ff3b30' }));
      lens.position.set(barX + 0.035, 0.02, 0.095); grp.add(lens);
    }
    // 镭射出光点：侧瞄时世界空间光束从人物手上这个模块射出
    var laserOrigin = new THREE.Object3D();
    laserOrigin.position.set(ls.m ? barX + 0.035 : muzzleX + 0.05, 0.02, 0.095);
    grp.add(laserOrigin);

    // 枪口空物体 + 枪口火焰：第三人称开火时曳光弹从人物手上这把枪出发
    var muzzle = new THREE.Object3D(); muzzle.position.set(muzzleX + 0.06, 0.01, 0); grp.add(muzzle);
    var flash = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.20, 8),
      new THREE.MeshBasicMaterial({ color: cfg.rec.tint, transparent: true, opacity: 0.9, depthWrite: false }));
    flash.rotation.z = -Math.PI / 2;          // 锥尖朝 +X（枪口方向）
    flash.position.set(muzzleX + 0.13, 0.01, 0); flash.visible = false;
    grp.add(flash);
    grp.userData = {
      scopeZoom: zoom, tubeLen: +tubeLen.toFixed(3), muzzleX: +muzzleX.toFixed(3),
      muzzle: muzzle, flash: flash, laserOrigin: laserOrigin, parts: {
        barrel: bm, stock: stk.m || 0, fore: fore.m || 0, rear: rear.m || 0,
        riser: rs.m || 0, laser: ls.m || 0, zoom: zoom
      }
    };
    return grp;
  }

  function disposeGun(g) {
    var geos = [], mats = [];
    g.traverse(function (o) {
      if (o.geometry && geos.indexOf(o.geometry) < 0) geos.push(o.geometry);
      if (o.material && mats.indexOf(o.material) < 0) mats.push(o.material);
    });
    for (var i = 0; i < geos.length; i++) geos[i].dispose();
    for (var j = 0; j < mats.length; j++) mats[j].dispose();
  }
  // 切枪 / 改枪后重建人物手上的枪，保证枪箱里换的配件进图就生效
  function applyWorldGun() {
    var ud = T.bodyMesh && T.bodyMesh.userData, pivot = ud && ud.gunPivot;
    if (!ud || !ud.isPlayer || !pivot) return;
    var old = ud.worldGun;
    if (old) { pivot.remove(old); disposeGun(old); }
    var wg = makeWorldGun();
    pivot.add(wg);
    ud.worldGun = wg;
  }

  /* ---------- 手持武器视图模型（每把枪外形明显不同） ---------- */
  function makeViewModel() {
    var grp = new THREE.Group();
    var metal = mat('#26292d', 0.45, 0.72);
    var dark = mat('#15181a', 0.85, 0.12);
    var glove = mat('#2a2f26', 0.9);
    var sleeve = mat('#6a7050', 0.92);
    var wood = mat('#5a3b22', 0.84, 0.04);
    var brass = mat('#9a7438', 0.38, 0.75);
    var glow = new THREE.MeshBasicMaterial({ color: '#5fd8e0' });
    // 镜片：透明玻璃（保留极淡青色反光），开镜时能透过镜片看清场景
    var glass = new THREE.MeshStandardMaterial({
      color: '#8fc4cc', roughness: 0.06, metalness: 0.1,
      transparent: true, opacity: 0.13, depthWrite: false,
      side: THREE.DoubleSide
    });
    var lensRim = mat('#3a4148', 0.4, 0.8);

    var wk = T.weapon || 'rifle';
    var cfg = GUN_CFG[wk] || GUN_CFG.rifle;
    var muzzleZ = -0.4;

    // 机匣（每把枪不同颜色，一眼可辨）
    var rc = cfg.recv;
    var bodyMat = mat(cfg.body || '#26292d', 0.55, 0.55);
    box(rc[0], rc[1], rc[2], bodyMat, 0, 0, -rc[2] / 2 + 0.1, grp);
    box(rc[0] * 0.72, rc[1] * 0.55, rc[2] * 0.6, dark, 0, rc[1] * 0.32, -rc[2] / 2 + 0.12, grp);

    // 枪管（枪口配件的挂点由 makeViewModel 末尾的 modParts 接管）
    if (cfg.barrel) {
      var br = cfg.barrel, bl = br[1], bz = -rc[2] * 0.6 - bl / 2 + 0.05;
      if (cfg.twin) {
        cyl(br[0], br[0], bl, metal, -0.055, 0.015, bz, grp, 'z');
        cyl(br[0], br[0], bl, metal, 0.055, 0.015, bz, grp, 'z');
      } else {
        cyl(br[0], br[0], bl, metal, 0, 0.015, bz, grp, 'z');
      }
      cyl(br[0] * 1.25, br[0] * 1.25, 0.08, dark, 0, 0.015, bz - bl / 2, grp, 'z');
      muzzleZ = bz - bl / 2 - 0.04;
      if (cfg.pump) {
        var pump = box(0.14, 0.10, 0.32, wood, 0, -0.06, bz + bl * 0.28, grp);
        grp.userData.pump = pump; grp.userData.pumpHome = pump.position.z;
      }
      if (cfg.bipod) {
        box(0.03, 0.30, 0.03, dark, -0.14, -0.16, muzzleZ + 0.14, grp).rotation.z = 0.42;
        box(0.03, 0.30, 0.03, dark, 0.14, -0.16, muzzleZ + 0.14, grp).rotation.z = -0.42;
      }
      if (cfg.coil) {
        for (var ci = 0; ci < 4; ci++) {
          var ring = new THREE.Mesh(new THREE.TorusGeometry(br[0] * 1.5, 0.012, 6, 14), glow);
          ring.position.set(0, 0.015, bz - bl * 0.2 + ci * bl * 0.14); grp.add(ring);
        }
      }
    }

    // 弹匣 / 弹鼓（单独成组，换弹时整组退出再插回）
    if (cfg.mag) {
      var mg2 = cfg.mag;
      var magGroup;
      if (mg2[3] === 'drum') {
        magGroup = new THREE.Group(); grp.add(magGroup);
        magGroup.position.set(0, -0.16, -rc[2] * 0.45);
        cyl(mg2[1] / 2, mg2[1] / 2, mg2[2], dark, 0, 0, 0, magGroup, 'x');
        cyl(mg2[1] / 4, mg2[1] / 4, mg2[2] + 0.02, brass, 0, 0, 0, magGroup, 'x');
        magGroup.rotation.x = 0;
      } else {
        magGroup = box(mg2[0], mg2[1], mg2[2], dark, 0, -mg2[1] / 2 - 0.04, -rc[2] * 0.42, grp);
        magGroup.rotation.x = -0.10;
      }
      grp.userData.mag = magGroup;
      grp.userData.magHome = magGroup.position.clone();
      grp.userData.magHomeRotX = magGroup.rotation.x;
    }

    // 握把
    if (cfg.grip) {
      var gp = cfg.grip;
      var gripMesh = box(gp[0], gp[1], gp[2], dark, 0, -gp[1] / 2 - 0.03, cfg.kind === 'pistol' ? -0.02 : 0.06, grp);
      if (cfg.kind === 'pistol') gripMesh.rotation.x = -0.18;
    }

    // 枪托（单独收集，装「无托」配件时可整体隐藏）
    var stockPieces = [];
    if (cfg.stock === 'solid') {
      stockPieces.push(box(0.12, 0.14, 0.36, dark, 0, -0.02, 0.34, grp));
      stockPieces.push(box(0.16, 0.22, 0.08, dark, 0, -0.08, 0.52, grp));
    } else if (cfg.stock === 'fold') {
      stockPieces.push(box(0.04, 0.12, 0.30, metal, 0.02, 0.02, 0.30, grp));
      stockPieces.push(box(0.04, 0.12, 0.30, metal, -0.02, 0.02, 0.30, grp));
      stockPieces.push(box(0.12, 0.14, 0.05, dark, 0, 0.02, 0.46, grp));
    } else if (cfg.stock === 'sniper') {
      stockPieces.push(box(0.14, 0.20, 0.52, wood, 0, -0.06, 0.40, grp));
      stockPieces.push(box(0.16, 0.26, 0.08, dark, 0, -0.10, 0.66, grp));
    }
    grp.userData.stockPieces = stockPieces;

    // ===== 瞄准镜（架在枪管上方，金属部分完整保留，仅镜片透明）=====
    var scope = new THREE.Group();
    scope.position.set(0, T.scopeY, -0.52);
    grp.add(scope);
    var tubeLen = cfg.scope[0], tubeR = cfg.scope[1];
    var tube = new THREE.Mesh(new THREE.CylinderGeometry(tubeR, tubeR, tubeLen, 16, 1, true), metal);
    tube.rotation.x = Math.PI / 2; tube.castShadow = true; scope.add(tube);
    var capFront = new THREE.Mesh(new THREE.RingGeometry(tubeR * 0.82, tubeR, 18), metal);
    capFront.position.z = -tubeLen / 2; scope.add(capFront);
    var capRear = new THREE.Mesh(new THREE.RingGeometry(tubeR * 0.7, tubeR, 18), metal);
    capRear.position.z = tubeLen / 2; scope.add(capRear);
    // 镜片：只有这里做成透明玻璃（外圈金属圈保持不动）
    var frontLens = new THREE.Mesh(new THREE.CircleGeometry(tubeR * 0.82, 18), glass);
    frontLens.position.z = -tubeLen / 2 - 0.002; scope.add(frontLens);
    var frontRim = new THREE.Mesh(new THREE.TorusGeometry(tubeR * 0.94, 0.014, 8, 18), lensRim);
    frontRim.position.z = -tubeLen / 2 - 0.004; scope.add(frontRim);
    var rearLens = new THREE.Mesh(new THREE.CircleGeometry(tubeR * 0.7, 18), glass);
    rearLens.position.z = tubeLen / 2 + 0.002; scope.add(rearLens);
    var rearRim = new THREE.Mesh(new THREE.TorusGeometry(tubeR * 0.9, 0.013, 8, 18), lensRim);
    rearRim.position.z = tubeLen / 2 + 0.004; scope.add(rearRim);
    // 调节旋钮
    box(0.05, 0.05, 0.05, lensRim, 0, tubeR + 0.03, 0, scope);
    box(0.04, 0.04, 0.04, lensRim, tubeR + 0.02, 0, 0, scope);
    // 镜架（连接镜筒与机匣）
    box(0.05, 0.1, 0.07, dark, 0, -(T.scopeY - 0.06), -0.12, scope);
    box(0.05, 0.1, 0.07, dark, 0, -(T.scopeY - 0.06), 0.12, scope);
    grp.userData.scope = scope;

    // 拉机柄（枪栓）：J 键经典检视时后拉
    var bolt = box(0.13, 0.07, 0.16, metal, 0.12, 0.09, -0.18, grp);
    grp.userData.bolt = bolt;
    grp.userData.boltHome = bolt.position.clone();

    // 双手
    var handR = box(0.18, 0.16, 0.2, glove, 0.02, -0.17, 0.02, grp);
    var handL = box(0.18, 0.16, 0.2, glove, -0.02, -0.13, -0.62, grp);
    box(0.19, 0.28, 0.22, sleeve, 0.02, -0.34, 0.1, grp);
    var sleeveL = box(0.19, 0.28, 0.22, sleeve, -0.02, -0.3, -0.7, grp);
    // 左手与套筒跟着弹匣动，换弹时能看到「摸弹匣」的动作
    grp.userData.handL = handL; grp.userData.handLHome = handL.position.clone();
    grp.userData.sleeveL = sleeveL; grp.userData.sleeveLHome = sleeveL.position.clone();

    // 枪口位置（用于曳光弹起点）
    var muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, muzzleZ - 0.02); grp.add(muzzle);
    grp.userData.muzzle = muzzle;

    // 枪口火焰：开火瞬间出现，尺寸与颜色按枪型不同（后坐力在模型上"看得见"）
    var rc0 = cfg.rec;
    var flashMat = new THREE.MeshBasicMaterial({
      color: rc0.tint, transparent: true, opacity: 0.95,
      depthWrite: false, side: THREE.DoubleSide
    });
    var flash = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.30, 9), flashMat);
    flash.rotation.x = -Math.PI / 2;      // 锥尖朝枪口前方（-Z）
    flash.position.set(0, 0.02, muzzleZ - 0.15);
    flash.visible = false;
    grp.add(flash);
    grp.userData.flash = flash;

    // ===== 枪箱配件挂点：7 个改枪位都有对应 3D 部件 =====
    var mp = {};
    var modMat = function (c) { return mat(c || '#2c3138', 0.7, 0.25); };
    grp.userData.muzzleBaseZ = muzzleZ;
    // 后握把
    mp.rear = box(0.115, 0.20, 0.115, modMat('#2a2f26'), 0, -0.19, 0.06, grp);
    // 前握把（垂直 / 斜角 / 两脚架由旋转与支脚区分）
    var fore = new THREE.Group(); fore.position.set(0, -0.10, muzzleZ * 0.55); grp.add(fore);
    box(0.09, 0.22, 0.09, modMat('#242a24'), 0, -0.10, 0, fore);
    var foreLegL = box(0.025, 0.24, 0.025, modMat('#23272a'), -0.10, -0.20, 0, fore);
    var foreLegR = box(0.025, 0.24, 0.025, modMat('#23272a'), 0.10, -0.20, 0, fore);
    fore.userData.legs = [foreLegL, foreLegR];
    mp.fore = fore;
    // 枪管配件（短 / 长 / 消音 / 消焰 / 重型）
    mp.barrel = cyl(0.075, 0.075, 0.22, modMat('#2e3236'), 0, 0.015, muzzleZ - 0.10, grp, 'z');
    // 后托加长块
    mp.stock = box(0.14, 0.16, 0.16, modMat('#242a24'), 0, -0.05, 0.60, grp);
    // 增高架（镜座）
    mp.riser = box(0.075, 0.07, 0.18, modMat('#3a4148'), 0, T.scopeY - 0.05, -0.52, grp);
    // 镭射模块（挂在枪管右侧）+ 发光镜片
    var laserGrp = new THREE.Group(); laserGrp.position.set(0.13, 0.01, muzzleZ * 0.62); grp.add(laserGrp);
    box(0.10, 0.09, 0.16, modMat('#1e2226'), 0, 0, 0, laserGrp);
    var lens = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8),
                              new THREE.MeshBasicMaterial({ color: '#ff3b30' }));
    lens.position.set(0, 0, -0.085); laserGrp.add(lens);
    mp.laser = laserGrp; mp.laserLens = lens;
    var laserOrigin = new THREE.Object3D();
    laserOrigin.position.set(0.13, 0.01, muzzleZ * 0.62 - 0.09); grp.add(laserOrigin);
    grp.userData.laserOrigin = laserOrigin;
    // 镭射光束：两点线段，终点每帧投影到真实命中点；命中点小球
    var beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    var beam = new THREE.Line(beamGeo, new THREE.LineBasicMaterial({
      color: '#ff3b30', transparent: true, opacity: 0.88, depthTest: false
    }));
    beam.frustumCulled = false; beam.visible = false; grp.add(beam);
    var dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8),
                             new THREE.MeshBasicMaterial({ color: '#ff3b30', depthTest: false }));
    dot.visible = false; grp.add(dot);
    grp.userData.laserBeam = beam; grp.userData.laserDot = dot;
    mp.scope = scope;                 // 倍镜配件改变镜筒长度 / 粗细
    grp.userData.modParts = mp;
    // 默认全部隐藏，由 applyModVisuals 按已装配件打开
    mp.rear.visible = mp.fore.visible = mp.barrel.visible = false;
    mp.stock.visible = mp.riser.visible = mp.laser.visible = false;

    grp.userData.handR = handR; grp.userData.handL = handL;
    return grp;
  }

  /* ---------- 复活桩：全场 3 座，开局随机 3 处出现 ----------
   * 每座桩独立每 3 秒在四周复活 1 名敌人；开局随桩一并出现 13 名敌人。
   * 桩可被射毁，摧毁后该桩停止增援。全场活敌有上限，避免无限堆积拖垮帧率。 */
  var SPIRE_COUNT = 3;
  var SPIRE_INTERVAL = 3000;
  var SPIRE_START_ENEMIES = 13;
  var SPIRE_RELOC_DIST = 62;      // 玩家跑太远时，三座桩重新部署到附近（无边界场地）

  function makeSpire() {
    var grp = new THREE.Group();
    var dark = mat('#2b3036', 0.55, 0.7), metal = mat('#59636b', 0.45, 0.75);
    var red = new THREE.MeshStandardMaterial({
      color: 0xd8392c, emissive: 0xb02018, emissiveIntensity: 0.9,
      roughness: 0.35, metalness: 0.25
    });
    // 底盘 + 四根支撑肋 + 立柱
    cyl(0.85, 0.95, 0.16, dark, 0, 0.08, 0, grp);
    cyl(0.62, 0.62, 0.10, metal, 0, 0.18, 0, grp);
    for (var i = 0; i < 4; i++) {
      var a = i * Math.PI / 2;
      box(0.10, 0.90, 0.10, dark, Math.sin(a) * 0.42, 0.62, Math.cos(a) * 0.42, grp);
    }
    cyl(0.22, 0.28, 2.20, metal, 0, 1.30, 0, grp);
    var core = cyl(0.34, 0.34, 0.86, red, 0, 1.62, 0, grp);
    cyl(0.38, 0.24, 0.24, dark, 0, 2.42, 0, grp);
    cyl(0.045, 0.045, 0.62, metal, 0, 2.85, 0, grp);
    var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff4030 }));
    beacon.position.set(0, 3.22, 0); grp.add(beacon);
    // 冲天红色光柱：几十米外也能一眼定位刷怪点
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.20, 9, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff3a28, transparent: true, opacity: 0.16,
        depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(0, 4.70, 0); grp.add(beam);
    // 地面红光圈 + 缓慢旋转的能量环
    var ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.040, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0xff4a38, transparent: true, opacity: 0.62, depthWrite: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.05; grp.add(ring);
    var halo = new THREE.Mesh(new THREE.CircleGeometry(1.9, 24),
      new THREE.MeshBasicMaterial({ color: 0xd03020, transparent: true, opacity: 0.16,
        depthWrite: false, side: THREE.DoubleSide }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.02; grp.add(halo);
    grp.userData = { core: core, coreMat: red, ring: ring, halo: halo, beam: beam,
                     beacon: beacon, phase: rnd() * 6.28 };
    return grp;
  }
  function spireDeadLook(sp) {
    var u = sp.mesh.userData;
    u.coreMat.emissive.setHex(0x000000);
    u.coreMat.color.setHex(0x3a3a3a);
    u.beacon.material.color.setHex(0x404040);
    u.ring.visible = false; u.halo.visible = false; u.beam.visible = false;
  }
  function clearSpires() {
    for (var i = 0; i < T.spires.length; i++) T.scene.remove(T.spires[i].mesh);
    T.spires.length = 0;
  }
  // 在参考点周围找随机位置：避开实体掩体，三座桩互相至少隔 15m
  function spireSpot(px, pz, taken) {
    // 关卡越高，三座桩铺得越开（地图/关卡布局保持不变，只改变随机布点环带）
    var ring = 20 + T.mission.level * 1.8;
    for (var t = 0; t < 32; t++) {
      var a = rnd() * Math.PI * 2, d = ring + rnd() * 22;
      var x = px + Math.sin(a) * d, z = pz + Math.cos(a) * d;
      if (collideAt(x, z, 1.4)) continue;
      var ok = true;
      for (var j = 0; j < taken.length; j++) {
        var dx = x - taken[j][0], dz = z - taken[j][1];
        if (dx * dx + dz * dz < 15 * 15) { ok = false; break; }
      }
      if (ok) return [x, z];
    }
    var a2 = rnd() * Math.PI * 2 + taken.length * 2.094;   // 兜底：等分三角
    return [px + Math.sin(a2) * (28 + T.mission.level * 1.8), pz + Math.cos(a2) * (28 + T.mission.level * 1.8)];
  }
  function spawnSpires(px, pz, quiet, states) {
    clearSpires();
    var taken = [];
    for (var i = 0; i < SPIRE_COUNT; i++) {
      var p = spireSpot(px, pz, taken); taken.push(p);
      var mesh = makeSpire(); mesh.position.set(p[0], 0, p[1]);
      T.scene.add(mesh);
      var st = states && states[i];
      var sp = { mesh: mesh, x: p[0], z: p[1], t: rnd() * SPIRE_INTERVAL * 0.5,
                 hp: st ? st.hp : 100, maxHp: 100, alive: st ? st.alive : true,
                 deadT: st && !st.alive ? 9999 : 0, id: i + 1 };
      if (!sp.alive) { spireDeadLook(sp); sp.mesh.rotation.z = 1.25; }
      T.spires.push(sp);
    }
    if (!quiet) { T.weaponTip = '发现 ' + SPIRE_COUNT + ' 座复活桩 · 每座每 3 秒增援'; T.weaponTipT = 2800; }
  }
  function aliveEnemyCount() {
    var n = 0;
    for (var i = 0; i < T.enemies.length; i++) if (!T.enemies[i].dead) n++;
    return n;
  }
  function spireOf(obj) {
    for (var i = 0; i < T.spires.length; i++)
      if (T.spires[i].alive && isChildOf(obj, T.spires[i].mesh)) return T.spires[i];
    return null;
  }
  function damageSpire(sp, dmg) {
    if (!sp || !sp.alive) return;
    sp.hp -= dmg;
    if (sp.hp > 0) return;
    sp.hp = 0; sp.alive = false; sp.deadT = 0;
    spireDeadLook(sp);
    T.weaponTip = '复活桩 ' + sp.id + ' 已摧毁 · 该桩停止增援';
    T.weaponTipT = 2400;
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
  }
  function updateSpires(dt) {
    if (T.paused || T.dead) return;
    // 无限场地：玩家跑离最近的桩太远时，整体搬迁到附近新的随机三处；已摧毁的桩保持摧毁状态
    T.spireRelocT += dt;
    if (T.spireRelocT > 1000) {
      T.spireRelocT = 0;
      var nearest = Infinity;
      for (var i = 0; i < T.spires.length; i++) {
        var dx = T.spires[i].x - T.player.x, dz = T.spires[i].z - T.player.z;
        nearest = Math.min(nearest, Math.sqrt(dx * dx + dz * dz));
      }
      if (nearest > SPIRE_RELOC_DIST && nearest < Infinity) {
        var st = T.spires.map(function (s) { return { alive: s.alive, hp: s.hp }; });
        spawnSpires(T.player.x, T.player.z, true, st);
        var left = 0;
        for (var q = 0; q < T.spires.length; q++) if (T.spires[q].alive) left++;
        T.weaponTip = '复活桩已转移至附近 · 剩余 ' + left + ' 座'; T.weaponTipT = 2200;
      }
    }
    var alive = aliveEnemyCount();
    for (var j = 0; j < T.spires.length; j++) {
      var sp = T.spires[j], u = sp.mesh.userData;
      var ph = T.elapsed / 1000 * 2 + u.phase;
      if (sp.alive) {
        u.coreMat.emissiveIntensity = 0.65 + Math.sin(ph) * 0.35;
        u.beacon.scale.setScalar(0.85 + Math.sin(ph * 1.6) * 0.25);
        u.ring.rotation.z += dt * 0.0006;
        sp.t += dt;
        if (sp.t >= SPIRE_INTERVAL) {
          sp.t -= SPIRE_INTERVAL;
          if (alive < T.maxEnemies) { spawnEnemy(sp); alive++; T.spireSpawned++; }
        }
      } else {
        sp.deadT += dt;
        sp.mesh.rotation.z = Math.min(1.25, sp.deadT / 700) * 1.25;
      }
    }
  }

  /* ---------- 敌人 ---------- */
  // from 省略 = 旧的「玩家周围远处」生成（调试兼容）；传复活桩 = 在桩四周随机复活
  function spawnEnemy(from) {
    var e = {
      mesh: makeSoldier(['#6f7a4a', '#7a7050', '#5a6a5a', '#7a6048'][Math.floor(rnd() * 4)]),
      hp: T.enemyHp, maxHp: T.enemyHp, fireT: 600 + rnd() * 1800,
      walk: rnd() * 6, dead: false, deadT: 0, hitT: 0,
      strafe: (rnd() - 0.5) * 2
    };
    var cx = from ? from.x : T.player.x, cz = from ? from.z : T.player.z;
    var minD = from ? 2.5 : 26, spanD = from ? 5.5 : 24;
    var a = rnd() * Math.PI * 2, dist = minD, ex = cx, ez = cz;
    for (var t = 0; t < 10; t++) {
      a = rnd() * Math.PI * 2; dist = minD + rnd() * spanD;
      ex = cx + Math.sin(a) * dist;
      ez = cz + Math.cos(a) * dist;
      if (collideAt(ex, ez, 1.1)) continue;
      if (!from) {
        var eyeP = new THREE.Vector3(T.player.x, 1.5, T.player.z);
        if (lineBlocked(eyeP, new THREE.Vector3(ex, 1.35, ez))) continue;
      }
      break;
    }
    e.mesh.position.set(ex, 0, ez);
    e.mesh.rotation.y = a;
    e.fromSpire = from ? from.id : 0;    // 记录复活来源，便于调试与统计
    T.scene.add(e.mesh);
    T.enemies.push(e);
  }

  function killAllEnemies() {
    for (var i = 0; i < T.enemies.length; i++) T.scene.remove(T.enemies[i].mesh);
    T.enemies.length = 0;
  }

  /* ---------- 击杀掉落：不消失的补给点 / 物资箱 ----------
   * 1) 站在上面（1.8m）自动拾取：50% 回 100 血 / 50% +50 备弹，冷却 2.6s；
   * 2) 站在上面按空格跳跃＝开箱：随机产出枪 / 护甲 / 子弹 / 血包 / 弹夹 / 急救，冷却 3s；
   * 补给点拾取或开箱后都不会消失，继续在地上旋转，只在超过 MAX_CRATES 个时回收最旧的。 */
  var MAX_CRATES = 24, CRATE_TAKE_CD = 2600, CRATE_OPEN_CD = 3000;
  var CRATE_LOOT = [
    { k: 'gun',    w: 12 }, { k: 'armor',  w: 14 }, { k: 'ammo', w: 24 },
    { k: 'medkit', w: 18 }, { k: 'mag',    w: 18 }, { k: 'hp',   w: 14 }
  ];
  function crateRoll() { var r = T.crateRoll >= 0 ? T.crateRoll : rnd(); return r < 0.5 ? 'hp' : 'ammo'; }

  function spawnAmmoPickup(x, z) {
    if (T.pickups.length >= MAX_CRATES) {
      var old = T.pickups.shift(); T.scene.remove(old.mesh);   // 只按数量上限回收最旧的，绝不因拾取消失
    }
    var grp = new THREE.Group();
    softBox(0.44, 0.28, 0.32, mat('#8a6a2c', 0.62, 0.35), 0, 0.16, 0, grp, 0.06);
    softBox(0.48, 0.07, 0.35, mat('#c9a44a', 0.45, 0.55), 0, 0.32, 0, grp, 0.03);
    for (var bi = -1; bi <= 1; bi++) cyl(0.045, 0.045, 0.18, mat('#e8c45e', 0.35, 0.7), bi * 0.11, 0.44, 0, grp);
    // 箱盖白色医疗十字：一眼看出这个补给点同时能回血
    var white = mat('#f0f4ee', 0.5, 0.25);
    box(0.26, 0.02, 0.06, white, 0, 0.36, -0.09, grp);
    box(0.06, 0.02, 0.26, white, 0, 0.36, -0.09, grp);
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.028, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd479, transparent: true, opacity: 0.72, depthWrite: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.04; grp.add(ring);
    var halo = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.72, 28),
      new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0.20, depthWrite: false, side: THREE.DoubleSide }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = 0.015; grp.add(halo);
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.30, 2.1, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd479, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 1.05; grp.add(beam);
    grp.position.set(x, 0, z);
    T.scene.add(grp);
    T.pickups.push({ mesh: grp, x: x, z: z, phase: rnd() * 6.28,
                     takeT: 0, openT: 0, takes: 0, opens: 0, roll: crateRoll() });
  }

  // 补给回血：优先写回主状态 player.hp，同时同步 TPS 内部血量，返回实际回复量
  function healFromPickup(amount) {
    var gp = g('player');
    var mx = (gp && gp.maxHp) || T.player.maxHp || 1000;
    var before = gp ? gp.hp : T.player.hp;
    var after = Math.min(mx, before + amount);
    if (gp) gp.hp = after;
    T.player.hp = after;
    return Math.round(after - before);
  }

  function clearPickups() {
    for (var i = 0; i < T.pickups.length; i++) T.scene.remove(T.pickups[i].mesh);
    T.pickups.length = 0;
    T.crateNear = null;
  }

  function bagRoomLeft() { return T.medkits + T.mags < T.bagCap; }
  function syncGear() {
    T.mission.armor = T.armor; T.mission.bag = T.bagLv;
    if (g('setTpsGear')) g('setTpsGear')(T.armor, T.bagLv);   // 同步回大厅配装页与本地存档
  }

  // 靠近补给点：50% 回 100 血 / 50% +50 备弹，之后包继续旋转
  function grabCrate(p) {
    p.takeT = CRATE_TAKE_CD; p.takes++;
    var was = p.roll, msg;
    if (was === 'hp') {
      var healed = healFromPickup(100);
      msg = '补给点 · 生命 +' + healed;
    } else {
      T.reserve += 50;                 // addReserve() 是换弹扣减，这里必须直接增加
      msg = '补给点 · 备弹 +50';
    }
    T.weaponTip = msg; T.weaponTipT = 1500;
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
    p.roll = crateRoll();             // 下一次领取重新 50/50
    return { roll: was, msg: msg, crates: T.pickups.length, takes: p.takes };
  }

  // 开箱奖励：背包等级越高，枪 / 护甲这类稀有产出权重越大
  function grantLoot(k) {
    var W = g('WEAPONS') || {}, AD = g('ARMOR_DEFS') || {};
    if (k === 'gun') {
      var keys = [];
      for (var q in W) if (W[q] && W[q].kind !== 'melee' && T.loadout.indexOf(q) < 0) keys.push(q);
      if (!keys.length) { T.reserve += 50; return '备弹 +50（枪已齐全）'; }
      var wk = keys[Math.floor(rnd() * keys.length)];
      T.magCache[T.weapon] = { ammo: T.ammo, reserve: T.reserve };
      T.loadout[T.slot] = wk; T.weapon = wk;      // 替换当前槽，配装仍严格最多 2 把
      var c = T.magCache[wk];
      if (c) { T.ammo = c.ammo; T.reserve = c.reserve; }
      else T.ammo = weaponDef().mag;
      T.reloadT = 0; T.reloadTotal = 0; T.fireT = 0; T.ads = false; T.canted = false;
      updateGunModel();
      return (W[wk] ? W[wk].name : wk) + ' 已换装';
    }
    if (k === 'armor') {
      if (T.armor < 3) { T.armor++; T.armorHp += (AD[T.armor] ? AD[T.armor].blocks : 5); }
      else T.armorHp = Math.min(40, T.armorHp + 10);
      syncGear();
      return (AD[T.armor] ? AD[T.armor].name : '护甲') + ' · 剩 ' + T.armorHp + ' 发';
    }
    if (k === 'ammo') { var n = 50 + T.bagLv * 5; T.reserve += n; return '备弹 +' + n; }
    if (k === 'medkit') {
      if (!bagRoomLeft()) { var h = healFromPickup(100); return '背包已满 · 生命 +' + h; }
      T.medkits++; return '血包 +1（F 使用 · 共 ' + T.medkits + '）';
    }
    if (k === 'mag') {
      if (!bagRoomLeft()) { T.reserve += 30; return '背包已满 · 备弹 +30'; }
      T.mags++; return '快速弹夹 +1（G 使用 · 共 ' + T.mags + '）';
    }
    return '急救 · 生命 +' + healFromPickup(100);
  }

  function openCrate(p) {
    if (!p || p.openT > 0 || T.dead || T.paused) return null;
    p.openT = CRATE_OPEN_CD; p.opens++;
    var pool = [], total = 0;
    for (var i = 0; i < CRATE_LOOT.length; i++) {
      var w = CRATE_LOOT[i].w + ((CRATE_LOOT[i].k === 'gun' || CRATE_LOOT[i].k === 'armor') ? T.bagLv * 3 : 0);
      pool.push({ k: CRATE_LOOT[i].k, w: w }); total += w;
    }
    var r = rnd() * total, pick = pool[pool.length - 1];
    for (i = 0; i < pool.length; i++) { r -= pool[i].w; if (r <= 0) { pick = pool[i]; break; } }
    var msg = grantLoot(pick.k);
    T.crateMsg = '物资箱开启 · ' + msg; T.crateMsgT = 2400;
    T.weaponTipT = 0;      // 开箱结果只由上方绿色横幅显示，避免与黄色拾取提示重复
    if (g('SFX') && g('SFX').armor) g('SFX').armor();
    return { key: pick.k, msg: msg, opens: p.opens, cd: p.openT, crates: T.pickups.length };
  }

  // 消耗品：F 用血包（回 100）、G 用快速弹夹（直接补满弹匣，无换弹动画）
  function useMedkit() {
    if (T.medkits <= 0 || T.dead || T.paused) return false;
    var h = healFromPickup(100);
    if (h <= 0) { T.weaponTip = '生命已满'; T.weaponTipT = 900; return false; }
    T.medkits--;
    T.weaponTip = '血包 · 生命 +' + h + '（剩 ' + T.medkits + '）'; T.weaponTipT = 1400;
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
    return true;
  }
  function useMag() {
    if (T.mags <= 0 || T.dead || T.paused) return false;
    var w = weaponDef();
    if (T.ammo >= w.mag) { T.weaponTip = '弹匣已满'; T.weaponTipT = 900; return false; }
    T.mags--; T.ammo = w.mag; T.reloadT = 0; T.reloadTotal = 0;
    T.weaponTip = '快速弹夹 · 弹匣补满（剩 ' + T.mags + '）'; T.weaponTipT = 1400;
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
    return true;
  }

  function updatePickups(dt) {
    T.crateNear = null;
    for (var i = T.pickups.length - 1; i >= 0; i--) {
      var p = T.pickups[i];
      if (p.takeT > 0) p.takeT -= dt;
      if (p.openT > 0) p.openT -= dt;
      p.phase += dt / 1000;
      p.mesh.rotation.y = p.phase * 1.1;                 // 捡完 / 开完仍一直在地上转
      p.mesh.position.y = 0.05 + Math.sin(p.phase * 2.2) * 0.06;
      var dx = p.x - T.player.x, dz = p.z - T.player.z;
      var near = dx * dx + dz * dz < 3.24;               // 1.8m 内
      if (near && !T.crateNear) T.crateNear = p;
      if (near && p.takeT <= 0) grabCrate(p);
    }
    if (T.crateMsgT > 0) T.crateMsgT -= dt;
  }

  // 3D 内改装备（暂停菜单「装备配置」）：护甲重算抵挡次数，背包重算容量并裁掉超容量物资
  function setGear(armor, bag) {
    if (armor != null) {
      T.armor = clamp(armor | 0, 0, 3);
      var AD = g('ARMOR_DEFS') || {}, d = AD[T.armor];
      T.armorHp = d ? d.blocks : 0;
    }
    if (bag != null) {
      T.bagLv = clamp(bag | 0, 0, 6); T.bagCap = 2 + T.bagLv * 2;
      var over = T.medkits + T.mags - T.bagCap;
      if (over > 0) T.mags = Math.max(0, T.mags - over);
      if (T.medkits + T.mags > T.bagCap) T.medkits = Math.max(0, T.bagCap - T.mags);
    }
    syncGear();
    T.weaponTip = '装备已更新 · ' + gearLabel(); T.weaponTipT = 1600;
    return { armor: T.armor, armorHp: T.armorHp, bag: T.bagLv, bagCap: T.bagCap };
  }
  function gearLabel() {
    var AD = g('ARMOR_DEFS') || {};
    return (AD[T.armor] ? AD[T.armor].name : '无护甲') + ' ' + T.armorHp + ' 发 · ' +
           T.bagLv + ' 级背包 ' + (T.medkits + T.mags) + '/' + T.bagCap;
  }

  /* ---------- 开始 / 停止 ---------- */
  function start(weapon, preset, mission) {
    if (!T.ready) return;
    // 出击任务：选关 / 商城难度 / 跑酷 / 1V1 入口统一传入；重开局沿用上局任务
    var m = mission || T.mission || {};
    var lv = clamp(m.level | 0, 0, 9), df = clamp(m.diff | 0, 0, 2);
    var arm = clamp(m.armor | 0, 0, 3), bag = clamp(m.bag | 0, 0, 6);
    T.mission = { level: lv, diff: df, fun: !!m.fun, duel: !!m.duel,
                  armor: arm, bag: bag, label: m.label || '' };
    // 出击装备随任务参数一起进 3D：护甲按 ARMOR_DEFS 的抵挡次数，背包决定血包 / 弹夹容量
    var AD = g('ARMOR_DEFS') || {}, def = AD[arm];
    T.armor = arm; T.armorHp = def ? def.blocks : 0;
    T.bagLv = bag; T.bagCap = 2 + bag * 2;
    T.medkits = 0; T.mags = 0; T.crateMsg = ''; T.crateMsgT = 0; T.crateNear = null;
    // 关卡与难度只影响敌方强度 + 复活桩布置环带；开局 13 敌 / 每桩 3 秒 / 上限 18 保持不变
    T.enemyHp = 100 + lv * 6 + df * 15;
    T.enemyDmg = 18 + lv * 1.2 + df * 3;
    // 出击配装由大厅传入（最多 2 把）；未传时退回武器栏里的前两把
    buildLoadout(weapon || (g('player') && g('player').wp), preset);
    T.player.x = 0; T.player.z = 12; T.player.y = 0; T.player.vy = 0; T.player.onGround = true;
    T.player.yaw = 0; T.player.pitch = 0;
    T.player.hp = T.player.maxHp = 1000;
    var gp = g('player');
    if (gp) { gp.hp = gp.maxHp || 1000; gp.dead = false; gp.deadT = 0; }
    T.reloadT = 0; T.reloadTotal = 0; T.fireT = 0; T.inspecting = 0; T.classicInspect = 0; T.ads = false;
    T.mouseDown = false; T.recoil = 0; T.kick = 0; T.kickSide = 0; T.flashT = 0;
    T.lastMoveT = 0; T.killCount = 0; T.elapsed = 0;
    T.hitMark = 0; T.hitKill = 0; T.hitDmg = 0; T.hitDmgT = 0;
    T.hitPart = 'body'; T.hitBars = 4; T.hitDmgKill = false;
    T.spawnT = 0; T.paused = false; T.firstPerson = false;
    T.dead = false; T.deadT = 0; T.deathBtns = []; T.hurtFlash = 0;
    T.lean = 0; T.leanTarget = 0; T.walkPhase = 0; T.moveAmt = 0;
    T.obstaclesOn = true;
    T.weaponTipT = 0; T.viewTipT = 0; T.pauseSub = '';
    T.relockTries = 0; T.blurred = false;
    T.lockFails = 0; T.lockBlocked = false; T.skipLockedMove = false; T.lockHintT = 7600;
    T.lookDX = 0; T.lookDY = 0; T.edgeX = 0; T.edgeY = 0; T.edgeT = 0; T.mouseMoveT = 0; T.edgeTick = false;
    T.camDistT = 1;
    if (T.relockTimer) { clearTimeout(T.relockTimer); T.relockTimer = 0; }
    T.lastMX = null; T.lastMY = null;   // 重置鼠标增量基准，防止视角跳变
    clearBlood();
    clearPickups();
    T.ammo = weaponDef().mag; T.reserve = 180;
    T.magCache = {}; T.magCache[T.weapon] = { ammo: T.ammo, reserve: T.reserve };
    T.camera.fov = 72; T.camera.updateProjectionMatrix();   // 重开时不要残留上局的高倍镜窄视野
    T.canted = false; T.cantedT = 0; T.adsBlend = 0; T.laserHit = null;
    killAllEnemies();
    T.spireSpawned = 0; T.spireRelocT = 0;
    spawnSpires(T.player.x, T.player.z);                                   // 开局随机 3 处出现复活桩
    for (var i = 0; i < SPIRE_START_ENEMIES; i++) spawnEnemy(T.spires[i % SPIRE_COUNT]);   // 随桩一并出现 13 名敌人
    T.active = true;
    T.canvas.style.display = 'block';
    if (T.bodyMesh) T.bodyMesh.visible = true;
    updateArena();
    updateGunModel();
    cursor(true);   // 战斗开始后全页面隐藏鼠标
    requestLock();  // 锁定指针；若浏览器拒绝则保持增量模式，点击画面可再次锁定
  }

  function stop() {
    T.active = false;
    T.keys = {}; T.mouseDown = false; T.ads = false; T.paused = false;
    T.blurred = false;
    T.dead = false; T.deadT = 0; T.deathBtns = []; T.hurtFlash = 0;
    T.lean = 0; T.leanTarget = 0;
    T.canted = false; T.cantedT = 0; T.adsBlend = 0; T.laserHit = null;
    T.lastMX = null; T.lastMY = null;
    T.canvas.style.display = '';
    if (T.bodyMesh) T.bodyMesh.visible = false;
    if (T.worldLaser) { T.worldLaser.beam.visible = false; T.worldLaser.dot.visible = false; }
    clearBlood();
    clearPickups();
    clearSpires();
    cursor(false);
    releaseLock();
  }

  /* ---------- 输入 ---------- */
  function bindInput() {
    window.addEventListener('keydown', function (e) {
      if (!T.active) return;
      // 键盘事件同样是用户手势：若首次锁定被浏览器拒绝（rAF 丢手势 / ESC 冷却期），
      // 玩家按任意键时再试一次，保证鼠标真正锁上、不受窗口边界限制
      if (!T.paused && !T.dead && document.pointerLockElement !== T.canvas) requestLock();
      T.keys[e.code] = true;
      // 暂停 / 阵亡：只响应 ESC（由 index.html 全局处理）与菜单点击，不接收战斗输入
      if (T.paused || T.dead) return;
      if (e.code === 'KeyR') startReload();
      if (e.code === 'KeyV' && T.inspecting <= 0 && T.classicInspect <= 0) T.inspecting = 1600;
      if (e.code === 'KeyJ' && T.inspecting <= 0 && T.classicInspect <= 0) startClassicInspect();
      if (e.code === 'KeyT') toggleView();
      if (e.code === 'KeyX' && !e.repeat) toggleCanted();   // 装镭射后：倾斜据枪 / 镭射瞄准
      // Q 左探头 / E 右探头：按一下偏过去并保持，再按同一键回正，按另一键换边
      if (e.code === 'KeyQ' && !e.repeat) T.leanTarget = T.leanTarget === -1 ? 0 : -1;
      if (e.code === 'KeyE' && !e.repeat) T.leanTarget = T.leanTarget === 1 ? 0 : 1;
      // 消耗品：F 血包（回 100 血）/ G 快速弹夹（直接补满弹匣）
      if (e.code === 'KeyF' && !e.repeat) useMedkit();
      if (e.code === 'KeyG' && !e.repeat) useMag();
      // 站在补给点上按空格跳跃＝开启物资箱（箱不消失，只进 3s 冷却），跳跃照常发生
      if (e.code === 'Space' && !e.repeat && T.crateNear) openCrate(T.crateNear);
      // 空格跳跃：落地后可再次起跳
      if (e.code === 'Space' && T.player.onGround) {
        T.player.vy = 6.4; T.player.onGround = false;
        if (g('SFX') && g('SFX').jump) g('SFX').jump();
      }
      // 数字键 1-7 选择对应枪械（火箭炮移除后，3D 模式共 7 把枪）
      var dm = /^Digit([1-2])$/.exec(e.code);
      if (dm) selectWeapon(parseInt(dm[1], 10) - 1);
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { T.keys[e.code] = false; });
    window.addEventListener('blur', function () { T.keys = {}; T.mouseDown = false; T.blurred = true; });

    // 注意：#cv 在 #tpsgl 上层盖住画布，真实点击落在 #cv 上。
    // 因此鼠标监听必须绑在 window（事件冒泡），不能绑在 T.canvas，否则永远收不到开火/开镜。
    window.addEventListener('mousedown', function (e) {
      if (!T.active || T.paused || T.dead) return;
      // 点在画面内才响应（暂停菜单区域由 index.html 的 cv 处理）
      e.preventDefault();
      if (e.button === 2) { T.ads = true; T.canted = false; }
      else if (e.button === 0) { T.mouseDown = true; fire(); }
    });
    window.addEventListener('mouseup', function (e) {
      if (!T.active || T.paused || T.dead) return;
      if (e.button === 2) T.ads = false;
      else if (e.button === 0) T.mouseDown = false;
    });
    window.addEventListener('contextmenu', function (e) { if (T.active && !T.dead) e.preventDefault(); });

    // 指针锁定状态：战斗时锁定指针、隐藏鼠标，可 360° 无死角连续旋转；
    // 只有按 ESC 暂停才显示鼠标。Chrome 在锁定态按 ESC 会强制解锁且通常不派发 keydown，
    // 所以「确实锁定过、又非失焦」的解锁直接视为按 ESC，兜底进入暂停。
    document.addEventListener('pointerlockchange', function () {
      var wasLocked = T.pointerLocked;
      T.pointerLocked = document.pointerLockElement === T.canvas;
      if (!T.active || T.dead) return;
      if (T.pointerLocked) {
        cursor(true);
        T.lastMX = null; T.lastMY = null;
        T.relockTries = 0;
        T.lockFails = 0; T.lockBlocked = false;
        // 锁定瞬间的首个 mousemove 常带有一次性的巨大 movementX（光标归位），
        // 丢弃它，避免「一进游戏视角猛地甩一下」
        T.skipLockedMove = true;
        return;
      }
      if (T.paused) return;
      // 浏览器在「锁定请求失败」时也会派发一次 change（且 pointerLockElement 为 null），
      // 之前并未真正锁定，这不是按 ESC 解锁：忽略即可，鼠标继续隐藏
      if (!wasLocked) { cursor(true); return; }
      // 切出窗口导致的解锁：不弹暂停菜单、不显示鼠标，回来后点击画面重新锁定
      if (T.blurred) {
        cursor(true);
        T.lockWanted = false;
        return;
      }
      pause();      // ESC 暂停：显示鼠标光标与暂停菜单
    });
    document.addEventListener('pointerlockerror', function () {
      T.pointerLocked = false;
      T.lockFails = (T.lockFails || 0) + 1;
      // 连续 3 次被拒（例如内嵌预览 iframe / 无头浏览器禁止指针锁定）：
      // 判定当前环境不支持锁定，停止无效重试，改用边缘续转并给出一次性说明
      if (T.lockFails >= 3) {
        T.lockBlocked = true;
        T.lockHintT = 7600;
        if (T.relockTimer) { clearTimeout(T.relockTimer); T.relockTimer = 0; }
        return;
      }
      // 浏览器在 ESC 解锁后有约 1 秒冷却期，恢复游戏时重锁可能被拒；延时重试
      if (T.active && !T.paused && !T.dead) scheduleRelock();
    });
    window.addEventListener('focus', function () {
      T.blurred = false;
      // 从别的窗口切回来：保持鼠标隐藏，并尝试重新锁定以继续 360° 旋转
      if (T.active && !T.paused && !T.dead && !T.pointerLocked) {
        T.relockTries = 0;
        requestLock();
        scheduleRelock();
      }
    });
    // 鼠标进入游戏区域后点击即可持续锁定旋转
    var stage = document.getElementById('stage');
    if (stage) stage.addEventListener('mousedown', function () {
      if (T.active && !T.paused && !T.dead && !T.pointerLocked) {
        // 真实点击是有效用户手势，允许重新尝试锁定（可能因 ESC 冷却期刚过而成功）
        T.lockBlocked = false; T.lockFails = 0; T.lockHintT = 0;
        requestLock();
      }
    }, true);

    window.addEventListener('mousemove', function (e) {
      if (!T.active || T.paused || T.dead) return;
      var dx, dy;
      if (document.pointerLockElement === T.canvas) {
        // 锁定指针：浏览器给出原始增量，停即停且不会撞窗口边缘
        if (T.skipLockedMove) { T.skipLockedMove = false; T.lastMoveT = Date.now(); return; }
        // 单次增量限幅：防止解锁/重锁瞬间出现异常大位移把视角甩飞
        dx = clamp(e.movementX || 0, -180, 180);
        dy = clamp(e.movementY || 0, -180, 180);
        T.edgeX = 0; T.edgeY = 0;
      } else {
        T.edgeX = 0; T.edgeY = 0;
        // 未锁指针：用「本次坐标 - 上次坐标」增量，绝不用相对中心的绝对位置，
        // 否则鼠标停在偏离中心处会持续产生转向（表现为惯性/漂移）
        if (T.lastMX == null) { T.lastMX = e.clientX; T.lastMY = e.clientY; T.lastMoveT = Date.now(); return; }
        dx = e.clientX - T.lastMX; dy = e.clientY - T.lastMY;
        T.lastMX = e.clientX; T.lastMY = e.clientY;
        // 指针锁定被禁用（内嵌预览 iframe / 浏览器拒绝）时的续转兜底：
        // 只在「鼠标仍在产生移动事件」时附加一个边缘步进，事件一停立刻不再转向。
        // 之前放在 update() 里按帧累加会让鼠标停在边缘时视图一直自转，正是"停不下来"的根因。
        var br = T.canvas && T.canvas.getBoundingClientRect();
        if (br && br.width > 0 && br.height > 0) {
          // 坐标夹到 [0,1]：鼠标跑出画布时倍率不能失控。
          // 这里只记录「边缘方向 + 强度」，真正的续转在 update() 里按时间匀速施加，
          // 不再按「每个事件固定步数」累加 —— 事件频率一变转速就忽快忽慢，正是旋转抽搐的根因。
          var fx = clamp((e.clientX - br.left) / br.width, 0, 1);
          var fy = clamp((e.clientY - br.top) / br.height, 0, 1);
          var ez = 0.10;
          T.edgeX = 0; T.edgeY = 0;
          if (fx < ez) T.edgeX = -(1 - fx / ez);
          else if (fx > 1 - ez) T.edgeX = (fx - (1 - ez)) / ez;
          if (fy < ez) T.edgeY = -(1 - fy / ez);
          else if (fy > 1 - ez) T.edgeY = (fy - (1 - ez)) / ez;
          if (T.edgeX || T.edgeY) { T.edgeT = Date.now(); T.edgeTick = true; }
        }
      }
      // 统一限幅：鼠标移出画布再回来（或预览面板边界跳跃）时 clientX 会突变，
      // 不限幅会让视角瞬间甩飞；正常甩头灵敏度不受影响
      dx = clamp(dx, -180, 180); dy = clamp(dy, -180, 180);
      T.lookDX += dx; T.lookDY += dy;    // 只累积，等渲染帧统一消费
      T.lastMoveT = T.mouseMoveT = Date.now();
    });
    // 滚轮切枪
    window.addEventListener('wheel', function (e) {
      if (!T.active || T.paused || T.dead) return;
      if (T.loadout.length < 2) return;
      e.preventDefault();
      cycleWeapon(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }

  /* ---------- 武器数据（复用游戏内 WEAPONS） ---------- */
  function weaponDef() {
    var W = g('WEAPONS');
    return (W && W[T.weapon]) || { mag: 30, rate: 130, dmg: 18, pellets: 1, spread: 0.05, range: 600, auto: true, reload: 1500 };
  }
  // 3D 战术行动：出击配装最多 2 把枪（进图前在大厅「出击配装」里选好）。
  // 步骤：1) 优先用外部传入的 preset；2) 没有则从武器栏取前两把；3) 再兜底默认 rifle/pistol。
  // 任何路径都强制去重并截断到 2，战斗中滚轮 / 1·2 / 暂停菜单都只在这两把之间切。
  var ALL_GUNS = ['pistol', 'smg', 'rifle', 'shotgun', 'mg', 'sniper', 'bounce'];
  var MAX_LOADOUT = 2;
  function buildLoadout(preferred, preset) {
    var W = g('WEAPONS') || {}, out = [], src = null;
    if (preset && preset.length) src = preset;
    else {
      var p = g('player');
      if (p && p.bar) src = p.bar.filter(function (x) { return !!x; });
    }
    if (!src) src = ['rifle', 'pistol'];
    for (var i = 0; i < src.length && out.length < MAX_LOADOUT; i++) {
      var k = src[i];
      if (W[k] && W[k].kind !== 'melee' && out.indexOf(k) < 0) out.push(k);
    }
    if (!out.length) {
      for (var j = 0; j < ALL_GUNS.length && out.length < 1; j++) {
        if (W[ALL_GUNS[j]] && W[ALL_GUNS[j]].kind !== 'melee') out.push(ALL_GUNS[j]);
      }
    }
    if (!out.length) out = ['rifle'];
    var idx = preferred ? out.indexOf(preferred) : -1;
    T.slot = idx >= 0 ? idx : 0;
    T.weapon = out[T.slot];
    T.loadout = out;
  }
  function selectWeapon(i) {
    if (T.paused || T.reloadT > 0 || T.inspecting > 0 || T.classicInspect > 0) return;
    if (!T.loadout.length || i < 0 || i >= T.loadout.length || i === T.slot) return;
    T.magCache[T.weapon] = { ammo: T.ammo, reserve: T.reserve };   // 收起的枪记住自己的弹药
    T.slot = i; T.weapon = T.loadout[i];
    var c = T.magCache[T.weapon];
    if (c) { T.ammo = c.ammo; T.reserve = c.reserve; }
    else { T.ammo = weaponDef().mag; T.reserve = 180; }
    T.reloadT = 0; T.reloadTotal = 0; T.fireT = 0; T.ads = false; T.recoil = 0;
    T.weaponTip = weaponDef().name + ' 已装备'; T.weaponTipT = 1300;
    T.canted = false; T.cantedT = 0;   // 新枪不一定装了镭射
    updateGunModel();
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
  }
  function cycleWeapon(dir) {
    if (!T.loadout.length) return;
    selectWeapon((T.slot + dir + T.loadout.length) % T.loadout.length);
  }
  function magCount() { return T.ammo; }
  function setMag(v) { T.ammo = v; }
  function reserveCount() { return T.reserve; }
  function addReserve(n) { T.reserve = Math.max(0, T.reserve - n); }
  function startReload() {
    if (T.reloadT > 0 || T.inspecting > 0 || T.classicInspect > 0 || T.paused) return;
    var w = weaponDef();
    if (magCount() >= w.mag || reserveCount() <= 0) return;
    T.reloadT = (w.reload || 1500) / (1 + Math.max(-0.5, modStat('reload') / 140));
    T.reloadTotal = T.reloadT;      // 动画进度按这个总时长归一化
    T.ads = false;                  // 换弹时收镜，避免侧翻后准心跟着镜筒乱跑
    if (g('SFX') && g('SFX').reload) g('SFX').reload();
  }

  /* ---------- 视角 / 检视 / 暂停 ---------- */
  function toggleView() {
    T.firstPerson = !T.firstPerson;
    // 信息提示由 HUD 顶部短暂显示
    T.viewTip = T.firstPerson ? '第一人称视角' : '越肩第三人称';
    T.viewTipT = 1400;
    if (g('SFX') && g('SFX').pick) g('SFX').pick();
  }
  function startClassicInspect() {
    T.inspecting = 0;
    T.classicInspect = 4200;   // 三段：看左 → 看右 → 拉栓
    if (g('SFX') && g('SFX').reload) g('SFX').reload();
  }
  function pause() {
    if (!T.active || T.paused || T.dead) return;
    T.paused = true;
    T.pauseAt = Date.now();
    T.keys = {}; T.mouseDown = false; T.ads = false;
    T.lastMX = null; T.lastMY = null;
    cursor(false);                       // 恢复鼠标光标，供菜单选择
    releaseLock();                       // 解锁指针，ESC 暂停后鼠标可见可选菜单
  }
  function resume() {
    if (!T.active || !T.paused || T.dead) return;
    T.paused = false;
    T.pauseSub = '';
    T.lastMX = null; T.lastMY = null;
    // 恢复时给用户手势一次重新锁定的机会（ESC 冷却期此时通常已过）
    T.lockBlocked = false; T.lockFails = 0;
    cursor(true);                        // 继续游戏：鼠标重新隐藏
    requestLock();
    // ESC 解锁后浏览器有冷却期，首次重锁可能失败，延时兜底重试
    T.relockTries = 0;
    scheduleRelock();
  }
  function togglePause() {
    if (!T.active) return;
    if (T.paused) {
      // 去抖：避免暂停瞬间紧接着的 keydown 立刻又恢复
      if (Date.now() - (T.pauseAt || 0) > 250) resume();
    } else pause();
  }
  // 暂停菜单点击命中：返回是否消费
  function handlePauseClick(x, y) {
    if (!T.paused) return false;
    for (var i = 0; i < T.pauseBtns.length; i++) {
      var b = T.pauseBtns[i];
      if (x >= b.r[0] && x <= b.r[0] + b.r[2] && y >= b.r[1] && y <= b.r[1] + b.r[3]) {
        b.cb(); return true;
      }
    }
    return false;
  }

  function applyModVisuals() {
    var ud = T.viewGun && T.viewGun.userData;
    if (!ud || !ud.modParts) return;
    var mp = ud.modParts, P = T.parts || {}, S = T.stats || defaultStats();
    var part = function (k) { return P[k] || { m: 0, a: {} }; };
    // 后握把：型号决定高矮 / 倾角 / 颜色
    var rear = part('rear');
    mp.rear.visible = !!rear.m;
    if (rear.m) {
      mp.rear.scale.set(1 + rear.m * 0.03, 0.8 + rear.m * 0.10, 1);
      mp.rear.rotation.x = -0.10 - (rear.m % 2) * 0.12;
      if (rear.c) mp.rear.material.color.set(rear.c);
    }
    // 前握把：垂直 / 斜角 / 折叠 / 两脚架 / 战术
    var fore = part('fore');
    mp.fore.visible = !!fore.m;
    if (fore.m) {
      var legs = mp.fore.userData.legs;
      legs[0].visible = legs[1].visible = (fore.m === 4);
      mp.fore.rotation.z = fore.m === 2 ? 0.32 : fore.m === 3 ? 0.15 : 0;
      mp.fore.rotation.x = fore.m === 2 ? -0.25 : 0;
      mp.fore.scale.set(1, fore.m === 4 ? 1.2 : fore.m === 3 ? 0.7 : 1, 1);
    }
    // 枪管：长度 / 粗细 / 颜色不同，枪口与火焰跟着前移
    var bar = part('barrel');
    mp.barrel.visible = !!bar.m;
    if (bar.m) {
      var len = [0, 0.12, 0.38, 0.30, 0.16, 0.34][bar.m];
      var rad = [0, 0.085, 0.055, 0.105, 0.095, 0.095][bar.m];
      mp.barrel.scale.set(rad / 0.075, len / 0.22, rad / 0.075);
      mp.barrel.position.z = ud.muzzleBaseZ - 0.02 - len / 2;
      if (bar.c) mp.barrel.material.color.set(bar.c);
      if (ud.muzzle) ud.muzzle.position.z = ud.muzzleBaseZ - len - 0.02;
      if (ud.flash) ud.flash.position.z = ud.muzzleBaseZ - len - 0.15;
    } else {
      if (ud.muzzle) ud.muzzle.position.z = ud.muzzleBaseZ - 0.02;
      if (ud.flash) ud.flash.position.z = ud.muzzleBaseZ - 0.15;
    }
    // 后托：m=5 为无托，隐藏原枪托
    var stk = part('stock');
    if (ud.stockPieces) for (var si = 0; si < ud.stockPieces.length; si++) ud.stockPieces[si].visible = stk.m !== 5;
    mp.stock.visible = !!stk.m && stk.m !== 5;
    if (mp.stock.visible) {
      mp.stock.scale.set(1, 0.7 + stk.m * 0.12, 0.6 + stk.m * 0.18);
      mp.stock.position.z = 0.52 + stk.m * 0.03;
    }
    // 倍镜：zoom 越大镜筒越长越粗；增高架抬高镜筒
    var zm = S.zoom || 1;
    var zoomS = Math.min(zm, 8);
    mp.scope.scale.set(1 + (zoomS - 1) * 0.022, 1 + (zoomS - 1) * 0.022, 1 + (zoomS - 1) * 0.05);
    mp.scope.position.y = T.scopeY + (S.riser || 0);
    var rs = part('riser');
    mp.riser.visible = !!rs.m;
    if (rs.m) {
      mp.riser.scale.set(1, 0.7 + (S.riser || 0) * 6, 1 + rs.m * 0.08);
      mp.riser.position.y = T.scopeY - 0.05 + (S.riser || 0) * 0.5;
    }
    // 镭射：装了才显示模块，光束 / 光点跟随配件颜色
    var ls = part('laser');
    mp.laser.visible = !!ls.m;
    if (ls.m && ls.c) mp.laserLens.material.color.set(ls.c);
    ud.laserBeam.material.color.set(S.laserColor || '#ff3b30');
    ud.laserDot.material.color.set(S.laserColor || '#ff3b30');
    ensureWorldLaser();
    T.worldLaser.beam.material.color.set(S.laserColor || '#ff3b30');
    T.worldLaser.dot.material.color.set(S.laserColor || '#ff3b30');
  }

  function updateGunModel() {
    // 切枪：按武器配置调整镜筒高度与比例，重建视图模型（枪型完全不同）
    var wk = T.weapon || 'rifle';
    var cfg = GUN_CFG[wk] || GUN_CFG.rifle;
    T.scopeY = cfg.scopeY;
    T.gunScale = cfg.scale;
    if (!T.camera) return;
    if (T.viewGun) T.camera.remove(T.viewGun);
    T.viewGun = makeViewModel();
    T.camera.add(T.viewGun);
    T.viewGun.scale.setScalar(cfg.scale);
    // 切枪后立刻清掉上一把枪残留的后坐，避免新枪带着旧枪的上抬姿态
    T.kick = 0; T.kickSide = 0; T.flashT = 0; T.recoil = 0;
    refreshMods();                 // 每把枪读自己的 7 个改枪位并刷新 3D 外观
  }

  /* ---------- 开火 ---------- */
  function fire() {
    if (!T.active || T.paused || T.dead) return;
    var w = weaponDef();
    if (T.reloadT > 0 || T.inspecting > 0 || T.classicInspect > 0 || T.fireT > 0) return;
    if (magCount() <= 0) { startReload(); return; }

    var rec = gunRec();
    T.camera.updateMatrixWorld(true);       // 保证镜筒投影用的是本帧最新姿态
    var muzzleWorld = new THREE.Vector3();
    var wg = T.bodyMesh && T.bodyMesh.userData.worldGun;
    if (!T.firstPerson && !T.ads && T.bodyMesh && T.bodyMesh.visible && wg && wg.userData.muzzle) {
      T.bodyMesh.updateMatrixWorld(true);   // 第三人称：曳光弹从人物手上的枪口射出
      wg.userData.muzzle.getWorldPosition(muzzleWorld);
    } else {
      T.viewGun.userData.muzzle.getWorldPosition(muzzleWorld);
    }
    // 射线从相机（准心）出发，保证「瞄哪打哪」；曳光弹仍从枪口画出
    // 开镜时准心会跟着镜筒移动，因此把射线方向补偿到准心的屏幕投影点，
    // 否则会出现「准心跟着镜子走上去了，子弹还打在屏幕正中」。
    var camOrigin = new THREE.Vector3(), aimDir = new THREE.Vector3();
    T.camera.getWorldPosition(camOrigin);
    T.camera.getWorldDirection(aimDir); aimDir.normalize();
    if (T.canted) aimDir.copy(laserAimDir());   // X 侧瞄：镭射方向就是弹道
    else if (T.ads) {
      var rp = reticleScreen();
      var tanH = Math.tan(T.camera.fov * Math.PI / 360);
      var ox = ((rp.x - VW / 2) / (VW / 2)) * tanH * (T.camera.aspect || VW / VH);
      var oy = (-(rp.y - VH / 2) / (VH / 2)) * tanH;
      var cRight = new THREE.Vector3(1, 0, 0).applyQuaternion(T.camera.quaternion).multiplyScalar(ox);
      var cUp = new THREE.Vector3(0, 1, 0).applyQuaternion(T.camera.quaternion).multiplyScalar(oy);
      aimDir.add(cRight).add(cUp).normalize();
    }

    var targets = [];
    for (var e = 0; e < T.enemies.length; e++) if (!T.enemies[e].dead) targets.push(T.enemies[e].mesh);
    for (var si = 0; si < T.spires.length; si++) if (T.spires[si].alive) targets.push(T.spires[si].mesh);   // 复活桩可射毁
    // 掩体是实体：子弹打在掩体上会停下，不会穿过去打到后面的敌人
    var blockers = T.obstaclesOn ? obstacleMeshes() : [];
    if (blockers.length) syncObstacles();

    var pellets = w.pellets || 1;
    var effRange = (w.range || 600) * modMul('range', 150);
    // 腰射三步：先按准心方向探测目标距离，再决定散布倍率（开镜 / 侧瞄不参与）
    var hipMul = 1;
    if (!T.ads && !T.canted) {
      var hipDist = aimTargetDistance(camOrigin, aimDir, targets, blockers, effRange);
      T.hipPct = hipAccuracy();
      T.hipDist = hipDist;
      T.hipTier = hipTierOf(hipDist);
      hipMul = hipSpreadMul(T.hipTier);
    }
    var baseSpread = w.spread * rec.spread * (1 + T.recoil * 0.35) * (1 - modStat('acc') / 180);
    for (var i = 0; i < pellets; i++) {
      // 3D 场景敌人在 26~50m，原 2D 散布角在三维下会偏出敌人身宽，按比例收窄。
      // 开镜最紧；X 侧瞄由据枪稳定性决定；腰射则用「出厂不满的精度 × 距离三档」。
      var spread;
      if (T.ads) spread = baseSpread * 0.10;
      else if (T.canted) spread = baseSpread * 0.25 * (1 - modStat('hold') / 220) * 0.55;
      else spread = baseSpread * 0.25 * hipMul;
      var dir = aimDir.clone();
      dir.x += (rnd() - 0.5) * spread * 2;
      dir.y += (rnd() - 0.5) * spread * 2;
      dir.normalize();

      var ray = new THREE.Raycaster(camOrigin, dir, 0, effRange);
      var hits = ray.intersectObjects(targets.concat(blockers), true);
      var end = camOrigin.clone().add(dir.clone().multiplyScalar(effRange));
      if (hits.length) {
        end = hits[0].point;
        var hitObj = hits[0].object;
        var isCover = blockers.indexOf(hitObj) >= 0;
        if (!isCover) {
          var sp = spireOf(hitObj);
          if (sp) damageSpire(sp, w.dmg * modMul('dmg', 150));   // 打掉复活桩 → 该桩停止刷怪
          else {
            for (var k = 0; k < T.enemies.length; k++) {
              if (isChildOf(hitObj, T.enemies[k].mesh)) {
                damageEnemy(T.enemies[k], w.dmg * modMul('dmg', 150), hitObj, hits[0].point);
                break;
              }
            }
          }
        }
      }
      spawnTracer(muzzleWorld, end, '#ffe08a');
    }

    setMag(magCount() - 1);
    T.fireT = w.rate || 130;
    // 每把枪的后坐力参数完全不同：手枪轻快、霰弹/狙击沉重且回正慢、机枪连射越打越飘
    var adsMul = (T.ads ? 0.82 : 1) * (1 - modStat('stab') / 180) * (T.canted ? 0.86 : 1);
    T.recoil = Math.min(1, T.recoil + rec.bloom * adsMul);
    T.kick = Math.min(1.45, T.kick + rec.k * adsMul);
    T.kickSide = clamp(T.kickSide + (rnd() - 0.5) * 2 * rec.side * adsMul, -0.38, 0.38);
    T.flashT = 85;
    var S = g('SFX');
    if (S) {
      if (T.weapon === 'mg' && S.mg) S.mg();
      else if (T.weapon === 'shotgun' && S.sg) S.sg();
      else if (T.weapon === 'sniper') { if (S.rl) S.rl(); }
      else if (S.shot) S.shot();
    }
  }
  function isChildOf(child, parent) {
    var p = child;
    while (p) { if (p === parent) return true; p = p.parent; }
    return false;
  }
  // 三段部位伤害：头最高 / 躯干中等 / 四肢最低
  var PART_DMG = { head: 3, body: 1, limb: 0.45 };
  var PART_NAME = { head: '爆 头', body: '躯 干', limb: '四 肢' };
  var PART_BARS = { head: 8, body: 4, limb: 4 };   // 爆头 8 根挤在一起，其余 4 根
  // 从命中网格向上找最近的部位标记；未标记时士兵根节点兜底为躯干
  function hitPartOf(obj) {
    var p = obj;
    while (p) {
      var v = p.userData && p.userData.part;
      if (v === 'head' || v === 'body' || v === 'limb') return v;
      p = p.parent;
    }
    return 'body';
  }
  // 伤害值沿用游戏设定：dmg 为敌人最大血量的百分比（TPS 敌人满血 100）
  function damageEnemy(e, dmg, hitObj, point) {
    if (e.dead) return false;
    var part = hitPartOf(hitObj);
    var applied = Math.max(1, Math.round(dmg * (PART_DMG[part] || 1)));
    e.hp -= applied;
    e.hitT = 260; e.hitPart = part; e.flashKill = false;
    T.hitPart = part; T.hitBars = PART_BARS[part] || 4;
    T.hitMark = 180; T.hitKill = 0; T.hitDmg = applied; T.hitDmgT = 620; T.hitDmgKill = false;
    spawnBlood(point, part === 'head' ? 1.5 : 1, false);   // 普通命中：白色反馈
    if (g('beep')) g('beep')(part === 'head' ? 760 : 190, 0.045, 'square', part === 'head' ? 0.06 : 0.045);
    if (e.hp <= 0) {
      e.hp = 0; e.dead = true; e.deadT = 0; T.killCount++;
      e.hitT = 320; e.flashKill = true;
      T.hitMark = 320; T.hitKill = 520; T.hitDmgKill = true;
      spawnBlood(point, 2.6, true);                          // 击杀：整组反馈转红
      spawnAmmoPickup(e.mesh.position.x, e.mesh.position.z);   // 每名敌人必掉一个永久旋转补给点（站上去可拾取 + 跳跃开箱）
      if (g('SFX') && g('SFX').die) g('SFX').die();
      var p = g('player'); if (p) p.coins += 2;
    }
    return true;
  }

  // 命中火花：命中点局部爆开、受重力下坠并淡出；普通命中白色，击杀红色
  function spawnBlood(point, scale, kill) {
    if (!point) return;
    if (!T.bloodGeo) T.bloodGeo = new THREE.SphereGeometry(0.055, 5, 4);
    if (T.bloods.length > 110) return;
    var n = Math.min(12, Math.max(4, Math.round(6 * scale)));
    for (var i = 0; i < n; i++) {
      var m = new THREE.Mesh(T.bloodGeo, new THREE.MeshBasicMaterial({
        color: kill ? (i % 4 === 0 ? '#ff5140' : '#9d1c14')
                    : (i % 4 === 0 ? '#ffffff' : '#c8d0d4'),
        transparent: true, opacity: 0.94, depthWrite: false
      }));
      m.position.copy(point);
      m.scale.setScalar(0.6 + rnd() * 0.9 * scale);
      T.scene.add(m);
      T.bloods.push({
        mesh: m, life: 520 + rnd() * 280, max: 800,
        vx: (rnd() - 0.5) * 3.6 * scale,
        vy: (0.6 + rnd() * 2.4) * scale,
        vz: (rnd() - 0.5) * 3.6 * scale
      });
    }
  }
  function clearBlood() {
    for (var i = 0; i < T.bloods.length; i++) {
      T.scene.remove(T.bloods[i].mesh);
      T.bloods[i].mesh.material.dispose();
    }
    T.bloods.length = 0;
  }

  function spawnTracer(from, to, color) {
    var dir = to.clone().sub(from), len = dir.length();
    if (len < 0.01) return;
    var m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, Math.min(len, 26), 5),
      new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.9 })
    );
    m.position.copy(from).add(dir.clone().normalize().multiplyScalar(Math.min(len, 26) / 2));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    T.scene.add(m);
    T.tracers.push({ mesh: m, life: 90, max: 90 });
  }

  /* ---------- 更新 ---------- */
  function update(dt) {
    if (!T.active || T.paused) return;   // 暂停：冻结全部游戏逻辑
    T.elapsed += dt;

    // ===== 视角：事件只累积增量，渲染帧统一消费 =====
    // 之前在每个 mousemove 里直接改 yaw/pitch：一帧内来 3 个事件就跳 3 倍、下一帧 0 个就不动，
    // 画面表现为旋转时一顿一顿地「抽搐」。改成帧内一次性施加后，转角与渲染节奏对齐。
    var lookX = T.lookDX, lookY = T.lookDY;
    T.lookDX = 0; T.lookDY = 0;
    // 未锁指针（预览面板）时的边缘续转：转速按 dt 固定，不随鼠标事件频率波动；
    // 但只有「本渲染帧内确实来过 mousemove 事件」才推进 —— 事件一停，下一帧立刻不转，
    // 严格保持「鼠标停下视角即停」，没有任何拖尾/惯性/自转。
    var edgeLive = document.pointerLockElement !== T.canvas && T.edgeTick && (T.edgeX || T.edgeY);
    T.edgeTick = false;
    var edgeYaw = 0, edgePitch = 0;
    if (edgeLive) {
      var ea = 3.0 * dt / 1000;          // 固定 3 rad/s
      edgeYaw = T.edgeX * ea;
      edgePitch = T.edgeY * ea * 0.85;
    }
    // 水平与俯仰都不设上限：可 360° 连续旋转、画面持续跟随（用欧拉角构造朝向，避免翻转奇异点）
    T.player.yaw += lookX * 0.0026 + edgeYaw;
    T.player.pitch -= lookY * 0.0022 + edgePitch;
    if (T.fireT > 0) T.fireT -= dt;
    if (T.hitMark > 0) T.hitMark -= dt;
    if (T.hitKill > 0) T.hitKill -= dt;
    if (T.hitDmgT > 0) T.hitDmgT -= dt;
    if (T.inspecting > 0) T.inspecting -= dt;
    if (T.classicInspect > 0) T.classicInspect -= dt;
    if (T.viewTipT > 0) T.viewTipT -= dt;
    if (T.weaponTipT > 0) T.weaponTipT -= dt;
    if (T.lockHintT > 0) T.lockHintT = Math.max(0, T.lockHintT - dt);   // 未锁定说明只显示开局数秒，不长期挡住准心

    // 换弹
    if (T.reloadT > 0) {
      T.reloadT -= dt;
      if (T.reloadT <= 0) {
        T.reloadT = 0; T.reloadTotal = 0;
        var w = weaponDef(), need = w.mag - magCount(), take = Math.min(need, reserveCount());
        setMag(magCount() + take); addReserve(take);
      }
    }

    // 移动
    var speed = (T.keys['ShiftLeft'] || T.keys['ShiftRight'] ? 11 : 6.5)
      * modMul('mob', 160) * (1 - T.cantedT * 0.12);
    var fwd = new THREE.Vector3(Math.sin(T.player.yaw), 0, -Math.cos(T.player.yaw));
    var right = new THREE.Vector3(Math.cos(T.player.yaw), 0, Math.sin(T.player.yaw));
    var mv = new THREE.Vector3();
    if (T.keys['KeyW'] || T.keys['ArrowUp']) mv.add(fwd);
    if (T.keys['KeyS'] || T.keys['ArrowDown']) mv.sub(fwd);
    if (T.keys['KeyD'] || T.keys['ArrowRight']) mv.add(right);
    if (T.keys['KeyA'] || T.keys['ArrowLeft']) mv.sub(right);
    if (mv.lengthSq() > 0) {
      mv.normalize().multiplyScalar(speed * dt / 1000);
      // 无边界：不再 clamp 坐标，地面/远景跟随玩家，掩体自动回收，可以一直走下去
      // 推出式碰撞：撞到实体会沿墙面滑走，不会卡在墙角
      var res = resolveCollision(T.player.x + mv.x, T.player.z + mv.z, PLAYER_R);
      T.player.x = res.x; T.player.z = res.z;
      T.moveAmt = Math.min(1, T.moveAmt + dt / 110);
      T.walkPhase += (speed > 8 ? 0.020 : 0.013) * dt;
    } else {
      T.moveAmt = Math.max(0, T.moveAmt - dt / 150);
    }
    // 空格跳跃：重力与落地
    if (!T.player.onGround) {
      T.player.vy -= 18 * dt / 1000;
      T.player.y += T.player.vy * dt / 1000;
      if (T.player.y <= 0) { T.player.y = 0; T.player.vy = 0; T.player.onGround = true; }
    }
    // 受伤红屏衰减 + 探头平滑过渡
    if (T.hurtFlash > 0) T.hurtFlash = Math.max(0, T.hurtFlash - dt);
    T.lean += (T.leanTarget - T.lean) * Math.min(1, dt / 105);
    T.cantedT = clamp(T.cantedT + (T.canted ? dt / 170 : -dt / 170), 0, 1);
    // 场地跟随 + 掩体回收
    updateArena();
    // 后坐力恢复：回正速度按当前枪型，重枪抬得高也落下得慢
    var recU = gunRec();
    T.recoil = Math.max(0, T.recoil - dt / (recU.rec * 2.4 / modMul('stab', 160)));
    T.kick = Math.max(0, T.kick - dt / recU.rec);
    T.kickSide *= Math.max(0, 1 - dt / (recU.rec * 0.9));
    if (T.flashT > 0) T.flashT = Math.max(0, T.flashT - dt);
    if (T.mouseDown && weaponDef().auto) fire();

    // 相机：第一人称 / 越肩第三人称（跟随跳跃高度）
    var eye = new THREE.Vector3(T.player.x, 1.62 + T.player.y, T.player.z);
    var dir = new THREE.Vector3(
      Math.sin(T.player.yaw) * Math.cos(T.player.pitch),
      Math.sin(T.player.pitch),
      -Math.cos(T.player.yaw) * Math.cos(T.player.pitch)
    );
    var leanOff = T.lean * (T.ads ? 0.55 : 1.0);
    if (T.firstPerson) {
      // 第一人称：镜头就在眼睛处，探头时轻微横移
      T.camera.position.copy(eye).add(right.clone().multiplyScalar(leanOff * 0.55));
    } else {
      var dist = 4.2 + (2.0 - 4.2) * T.adsBlend;
      var shoulder = (1.15 + (0.55 - 1.15) * T.adsBlend) + leanOff;   // 越肩：镜头偏右，探头时侧移
      var camPos = eye.clone().sub(dir.clone().multiplyScalar(dist)).add(right.clone().multiplyScalar(shoulder));
      camPos.y += (0.58 + (0.18 - 0.58) * T.adsBlend) - Math.abs(leanOff) * 0.10;
      // 相机也不能穿进实体掩体：细分试探求出可用「距离系数」，再对系数做时间平滑。
      // 原来只有 6 段且直接 copy 命中点，旋转经过掩体时命中段一跳，相机就瞬移一大截 ——
      // 这是旋转时画面「抽搐」的另一个来源；现在距离只能连续变化。
      var rawCam = camPos.clone(), wantT = 1;
      for (var ci = 1; ci <= 16; ci++) {
        var ct = ci / 16;
        var test = eye.clone().lerp(rawCam, ct);
        if (collideAt(test.x, test.z, 0.28)) { wantT = Math.max(0.18, ct - 0.06); break; }
      }
      T.camDistT += (wantT - T.camDistT) * Math.min(1, dt / 70);
      camPos.copy(eye.clone().lerp(rawCam, T.camDistT));
      // 抬头/翻转时相机不能钻到地面以下：地面是单面材质，从背面看会被遮挡成黑屏，
      // 这就是垂直方向的「死角」。把相机高度限制在地面之上，朝向仍由完整 pitch 决定，
      // 因此画面可以连续翻转 360° 而不中断、不穿模。
      camPos.y = clamp(camPos.y, 0.55, eye.y + 1.6);
      T.camera.position.copy(camPos);
    }
    // 用欧拉角直接构造朝向：'YXZ' 下 rotation.x=pitch、rotation.y=-yaw 恰好得到上面的 dir。
    // 不用 lookAt，俯仰越过 ±90° 也不会出现奇异/卡死，画面可随鼠标 360° 连续旋转。
    T.camera.rotation.set(T.player.pitch, -T.player.yaw - (T.firstPerson ? 0 : 0.025), 0, 'YXZ');
    T.camera.rotateZ(-T.lean * 0.13);        // 探头时画面侧倾
    T.camera.rotateZ(-0.055 * T.cantedT);    // X 侧瞄：画面跟着枪轻微倾斜

    // 玩家身体 + 行走动画：腿部交替、手臂反向摆动、身体起伏与轻侧倾
    if (T.bodyMesh) {
      // 相机贴到地面附近时隐藏身体，避免看到腿部/身体内部穿模
      T.bodyMesh.visible = T.adsBlend < 0.6 && !T.firstPerson && !T.dead && T.camera.position.y > 0.95;
      if (T.bodyMesh.visible) {
        var amp = T.moveAmt * (T.player.onGround ? 1 : 0.3);
        var sw = Math.sin(T.walkPhase) * 0.62 * amp;
        var bob = Math.abs(Math.sin(T.walkPhase)) * 0.055 * amp;
        var ud = T.bodyMesh.userData;
        T.bodyMesh.position.set(T.player.x, T.player.y + bob, T.player.z);
        T.bodyMesh.rotation.set(T.player.onGround ? 0 : -0.10, T.player.yaw,
                                T.lean * 0.16 + Math.sin(T.walkPhase) * 0.025 * amp);
        ud.legL.rotation.x = T.player.onGround ? sw : 0.42;
        ud.legR.rotation.x = T.player.onGround ? -sw : -0.28;
        ud.armL.rotation.x = T.player.onGround ? -sw * 0.55 : -0.35;
        ud.armR.rotation.x = T.player.onGround ? sw * 0.55 : -0.35;
        ud.gunPivot.rotation.x = -T.player.pitch * 0.6 + Math.abs(Math.sin(T.walkPhase)) * 0.03 * amp;
        // 换弹时第三人称也能看到角色抬手换匣、枪身微抬
        var rbend = (T.reloadT > 0 && T.reloadTotal > 0)
          ? Math.sin(Math.PI * clamp(1 - T.reloadT / T.reloadTotal, 0, 1)) : 0;
        ud.armL.rotation.x -= rbend * 0.42;
        ud.armR.rotation.x += rbend * 0.15;
        ud.gunPivot.rotation.x += rbend * 0.12;
        ud.gunPivot.rotation.z = -0.55 * T.cantedT;   // X 侧瞄：人物手上的枪也斜过来
      }
    }
    // 后坐力抬头：镜头与枪口同步上抬（开镜/腰射都生效），幅度按枪型
    var recC = gunRec();
    T.camera.rotateX((T.kick * recC.cam + T.recoil * 0.006) * (1 - modStat('stab') / 200));
    T.camera.rotateY(T.kickSide * 0.16);   // 水平随机偏转也带一点镜头甩动

    // ===== 开镜速度（本轮提速）=====
    // 基准时间常数由 90ms 降到 40ms；倍镜倍率越高再额外加速（4× 1.6×、8× 2.4×）。
    // 配件「开镜速度」属性仍生效，但影响幅度收在 0.82~1.25：8 倍镜自带 -22 开镜惩罚
    // （叠满后会被 clamp 到 -40），不设下限的话高倍镜再怎么加速都会被拖回慢速。
    // 用 1-exp(-dt/τ) 而不是 dt/τ：不同帧率下收敛速度一致，也避免 dt 抖动造成快慢不一。
    var zoom = Math.max(1, (T.stats && T.stats.zoom) || 1);
    var adsAttr = clamp(1 + modStat('ads') / 100, 0.82, 1.25);
    var zoomAccel = 1 + Math.min(1.4, (zoom - 1) * 0.20);
    var adsTau = Math.max(8, 40 / adsAttr / zoomAccel);
    T.adsTau = +adsTau.toFixed(2);      // 暴露给 _debug.state()，便于回归验证开镜速度
    var adsK = 1 - Math.exp(-dt / adsTau);
    T.adsBlend += ((T.ads ? 1 : 0) - T.adsBlend) * adsK;
    // 倍镜倍率直接决定开镜视野：以 60° 为基准除以倍率，8 倍镜 ≈ 8° 视野（约 8 倍放大）；
    // 机械瞄具 / 红点等 1 倍镜仍保持原来的 46° 机瞄视野。
    var adsFov = clamp(60 / zoom, 8, 46);
    var targetFov = 72 + (adsFov - 72) * T.adsBlend + (66 - 72) * T.cantedT;
    // FOV 再单独提速：高倍镜的 72°→8° 跨度极大，跟 adsBlend 同速会显得「镜头还没到位」
    var fovK = 1 - Math.exp(-dt / Math.max(6, adsTau * 0.68));
    T.camera.fov += (targetFov - T.camera.fov) * fovK;
    T.camera.updateProjectionMatrix();

    // 视图模型位置基准：第一人称持枪更居中靠下；越肩在右下
    var baseX = T.firstPerson ? 0.16 : 0.30;
    var baseY = T.firstPerson ? -0.26 : -0.30;
    var baseZ = T.firstPerson ? -0.46 : -0.42;
    // 开镜：把镜筒中心（枪组局部 y=scopeY，乘以缩放）对齐到准星（相机 y=0），
    // 于是镜子落在画面正中、枪身自然沉在镜子下方；焦平面 z 略微拉近让镜筒更清晰。
    var gunS = T.gunScale || 1;
    // 增高架会把镜筒抬高，开镜对齐必须把 riser 一起算进去：8 倍镜视野只有 8°，
    // 一点偏移就会被放大成「镜筒内壁糊满整屏」。
    var scopeCenterY = T.scopeY + ((T.stats && T.stats.riser) || 0);
    var aimY = -scopeCenterY * gunS;
    // 倍率越高视野越窄，把视图模型往后推，镜圈才会留在画面边缘而不是包住相机
    var zoomNow = Math.max(1, (T.stats && T.stats.zoom) || 1);
    var adsZ = -0.5 - Math.max(0, zoomNow - 1) * 0.16;
    var recG = gunRec();
    var gx = T.ads ? 0 : baseX, gy = T.ads ? aimY : baseY, gz = T.ads ? adsZ : baseZ;
    // 后坐力作用在枪模型上：向后退 + 向上抬 + 绕 X 上翻 + 水平甩动，全部按枪型取值。
    // 后坐位移与上翻角都要封顶：透视相机下枪太靠近镜头会被放大到占满屏幕、
    // 镜筒也会翻出画面（重枪单发 kick 就能到 1.3）。封顶后镜子始终留在画面内，
    // 准心投影因此能一直贴在镜片里。
    gz += Math.min(T.kick * recG.back, 0.12);
    gy += Math.min(T.kick * recG.rise * 0.13, 0.055);
    // 正值 rx = 枪口上抬（枪管指向 -Z，绕 X 正向旋转使枪口向 +Y 抬）
    var rx = Math.min(T.kick * recG.rise * 1.15 + T.recoil * recG.rise * 0.10, 0.34);
    var ry = T.kickSide * 0.9, rz = -T.kickSide * 0.30;
    var boltZ = T.viewGun.userData.boltHome ? T.viewGun.userData.boltHome.z : -0.18;

    if (T.inspecting > 0) {
      // V 键快速检视：翻转查看
      var t = 1 - T.inspecting / 1600;
      gx = 0.05; gy = -0.18 + Math.sin(t * Math.PI) * 0.12; gz = -0.42;
      rx = Math.sin(t * Math.PI * 2) * 0.25; ry = -0.5 + Math.sin(t * Math.PI) * 0.9; rz = -0.35;
    } else if (T.classicInspect > 0) {
      // J 键经典检视：三段 —— 看左侧 → 看右侧 → 拉枪栓
      var p = 1 - T.classicInspect / 4200;   // 0→1
      gx = 0.06; gy = -0.16; gz = -0.40;
      if (p < 0.28) {                 // 第 1 段：转向看枪械左侧
        var k = p / 0.28;
        ry = smooth(k) * 1.15; rz = -0.12; rx = 0.06;
      } else if (p < 0.56) {          // 第 2 段：转向看枪械右侧
        var k = (p - 0.28) / 0.28;
        ry = 1.15 - smooth(k) * 2.3; rz = 0.12; rx = 0.06;
      } else if (p < 0.82) {          // 第 3 段：拉一下枪栓（后拉再复位）
        var k = (p - 0.56) / 0.26;
        ry = -1.15 * (1 - smooth(k)); rz = 0;
        boltZ = boltZ + Math.sin(Math.PI * k) * 0.26;   // 拉机柄后移
      } else {                        // 收尾：回正
        var k = (p - 0.82) / 0.18;
        ry = -1.15 * (1 - smooth(k)); rz = 0;
        boltZ = boltZ + Math.sin(Math.PI * Math.min(1, (0.82 + 0.13 - p) / 0.13)) * 0.05;
      }
    } else if (T.reloadT > 0 && T.reloadTotal > 0) {
      // ===== R 换弹动作：下沉侧翻 → 退弹匣 → 插新弹匣 → 拉枪栓 → 回正 =====
      var rp = clamp(1 - T.reloadT / T.reloadTotal, 0, 1);
      var seg = function (a, b) { return smooth(clamp((rp - a) / (b - a), 0, 1)); };
      var down = seg(0, 0.16) * (1 - seg(0.84, 1));
      gx = 0.16 - 0.10 * down;
      gy = (T.ads ? aimY : baseY) - 0.20 * down;
      gz = (T.ads ? adsZ : baseZ) - 0.06 * down;
      rx = 0.32 * down; ry = -0.45 * down; rz = 0.40 * down;
      // 新弹匣插好后拉一下枪栓（后拉 → 弹回）
      var pull = seg(0.66, 0.76) * (1 - seg(0.78, 0.88));
      boltZ = boltZ + pull * 0.24;
    }
    // 走路时枪身轻微摆动 + 探头横移与侧倾，动作跟着身体一起动
    gx += Math.sin(T.walkPhase) * 0.014 * T.moveAmt + T.lean * 0.045;
    gy += Math.abs(Math.sin(T.walkPhase)) * 0.011 * T.moveAmt;
    rz += -T.lean * 0.09;
    // X 侧瞄：整枪斜过来，让机匣侧面的镭射模块对准视线
    rz += -0.55 * T.cantedT;
    gx += 0.06 * T.cantedT;
    gy -= 0.02 * T.cantedT;
    // 越肩第三人称的「常态」只显示 3D 人物，镜头前不再挂一把怼脸的手持枪（和平精英式）。
    // 只有第一人称、开镜贴镜、X 侧瞄、检视、换弹这些确实要看枪的场景才显示视图模型。
    // 注意用 visible 而不是从相机移除：枪口坐标、镜筒投影、镭射光束仍要继续参与计算。
    T.viewGun.visible = T.firstPerson || T.ads || T.adsBlend > 0.35 ||
                        T.inspecting > 0 || T.classicInspect > 0 || T.reloadT > 0;
    T.viewGun.rotation.set(rx, ry, rz);
    // 抬枪贴镜同样提速：开镜 / 收镜用 24ms，平时保留 70ms 的自然摆动；
    // 后坐回弹仍是 28ms。与 adsK 一致用指数收敛，帧率无关。
    var gunPosTau = T.kick > 0.02 ? 28 : ((T.ads || T.adsBlend > 0.04) ? 24 : 70);
    T.viewGun.position.lerp(new THREE.Vector3(gx, gy, gz),
                            1 - Math.exp(-dt / gunPosTau));

    // ===== 换弹时弹匣真的退出再插回，左手跟着去摸弹匣 =====
    var ud = T.viewGun.userData;
    if (ud.mag && ud.magHome) {
      var rprog = T.reloadTotal > 0 ? clamp(1 - T.reloadT / T.reloadTotal, 0, 1) : 1;
      var drop = 0;
      if (T.reloadT > 0) {
        if (rprog < 0.44) drop = smooth(clamp((rprog - 0.14) / 0.30, 0, 1)) * 0.62;  // 旧弹匣落下
        else drop = (1 - smooth(clamp((rprog - 0.46) / 0.24, 0, 1))) * 0.62;         // 新弹匣插回
      }
      ud.mag.position.set(ud.magHome.x, ud.magHome.y - drop, ud.magHome.z + drop * 0.10);
      ud.mag.rotation.x = (ud.magHomeRotX || 0) - drop * 0.55;
      if (ud.handL && ud.handLHome) {
        ud.handL.position.set(ud.handLHome.x, ud.handLHome.y - drop * 0.45, ud.handLHome.z + drop * 0.06);
        ud.handL.rotation.z = -drop * 0.35;
      }
      if (ud.sleeveL && ud.sleeveLHome) {
        ud.sleeveL.position.set(ud.sleeveLHome.x, ud.sleeveLHome.y - drop * 0.34, ud.sleeveLHome.z + drop * 0.05);
      }
    }
    // 1) 拉机柄被后坐推着往后退
    if (ud.bolt) ud.bolt.position.z = boltZ + T.kick * 0.055;
    // 2) 泵动式霰弹枪的护木前后滑动
    if (ud.pump) ud.pump.position.z = ud.pumpHome + T.kick * 0.10;
    // 3) 枪口火焰：尺寸/颜色按枪型，开火瞬间闪一下
    if (ud.flash) {
      var fl = ud.flash;
      fl.visible = T.flashT > 0;
      if (fl.visible) {
        var ft = Math.min(1, T.flashT / 85);   // 归一化，避免异常时长把火焰放大到遮屏
        fl.scale.setScalar(recG.flash * (0.65 + ft * 0.6));
        fl.material.opacity = Math.min(1, T.flashT / 55);
        fl.rotation.z = (T.elapsed * 0.08) % (Math.PI * 2);
      }
    }
    // 第三人称常态看的是人物手上的枪，枪口火焰也要长在那把枪上
    var wg = T.bodyMesh && T.bodyMesh.userData.worldGun;
    if (wg && wg.userData.flash) {
      var wf = wg.userData.flash;
      wf.visible = T.flashT > 0 && !T.firstPerson && !!T.bodyMesh.visible && !T.ads;
      if (wf.visible) wf.scale.setScalar(recG.flash * (0.6 + Math.min(1, T.flashT / 85) * 0.6));
    }
    // 4) 枪身沿 Z 轻微压缩回弹，模拟整枪受力形变
    var sq = 1 - T.kick * 0.030;
    T.viewGun.scale.set(gunS * sq, gunS * sq, gunS * (1 + T.kick * 0.022));

    // 阴影光跟随玩家
    T.keyLight.position.set(T.player.x - 40, 90, T.player.z + 60);
    T.keyLight.target.position.set(T.player.x, 0, T.player.z);
    T.keyLight.target.updateMatrixWorld();
    updateLaser();                    // 镭射光束终点跟随真实命中点

    if (!T.testFreeze) updateEnemies(dt);
    updatePickups(dt);      // 补给点：持续旋转、站上去拾取（不消失）、空格开箱

    // 曳光弹衰减
    for (var i = T.tracers.length - 1; i >= 0; i--) {
      var tr = T.tracers[i]; tr.life -= dt;
      tr.mesh.material.opacity = Math.max(0, tr.life / tr.max);
      if (tr.life <= 0) { T.scene.remove(tr.mesh); tr.mesh.geometry.dispose(); tr.mesh.material.dispose(); T.tracers.splice(i, 1); }
    }
    // 血花物理与淡出
    for (var bi = T.bloods.length - 1; bi >= 0; bi--) {
      var bl = T.bloods[bi]; bl.life -= dt;
      bl.vy -= dt * 0.009;
      bl.mesh.position.x += bl.vx * dt / 1000;
      bl.mesh.position.y += bl.vy * dt / 1000;
      bl.mesh.position.z += bl.vz * dt / 1000;
      if (bl.mesh.position.y < 0.05) { bl.mesh.position.y = 0.05; bl.vy = 0; bl.vx *= 0.7; bl.vz *= 0.7; }
      bl.mesh.material.opacity = Math.max(0, Math.min(0.94, bl.life / bl.max));
      if (bl.life <= 0) { T.scene.remove(bl.mesh); bl.mesh.material.dispose(); T.bloods.splice(bi, 1); }
    }

    // 水面流动
    if (T.mats.sea && T.mats.sea.map) T.mats.sea.map.offset.x += dt * 0.00002;

    // 复活桩接管全部增援：每座桩每 3 秒在四周复活 1 名敌人，旧的「玩家附近随机补充」已停用
    if (!T.testFreeze) updateSpires(dt);
  }

  function updateEnemies(dt) {
    var px = T.player.x, pz = T.player.z;
    for (var i = T.enemies.length - 1; i >= 0; i--) {
      var e = T.enemies[i];
      var m = e.mesh;
      if (e.dead) {
        e.deadT += dt;
        m.rotation.z = Math.min(1.5, e.deadT / 500) * 1.5;
        if (e.deadT > 4200) { T.scene.remove(m); T.enemies.splice(i, 1); }
        continue;
      }
      var dx = px - m.position.x, dz = pz - m.position.z;
      var dist = Math.sqrt(dx * dx + dz * dz);
      var ang = Math.atan2(dx, dz);
      m.rotation.y = ang;

      // 受击反馈：普通命中全身泛白、击杀瞬间泛红 + 后仰，随后恢复
      var flash = 0;
      if (e.hitT > 0) {
        e.hitT -= dt;
        flash = Math.max(0, e.hitT / 260);
      }
      m.rotation.x = -0.20 * flash;
      var fm = m.userData.flashMats || [];
      var fc = e.flashKill ? [0.92, 0.05, 0.03] : [0.85, 0.86, 0.88];
      for (var fi = 0; fi < fm.length; fi++) {
        fm[fi].emissive.setRGB(fc[0] * flash, fc[1] * flash, fc[2] * flash);
      }

      // 追击 / 侧移（受击瞬间停顿，让反馈更清晰）
      var move = 0;
      if (flash <= 0) {
        var notice = clamp(13 * (1 - modStat('conceal') / 160), 6, 20);   // 隐蔽性高 → 敌人更晚察觉
        if (dist > notice) move = 1;
        else if (dist < 7) move = -0.6;
      }
      var vx = Math.sin(ang) * move * 3.4 * dt / 1000 + Math.cos(ang) * e.strafe * 1.4 * dt / 1000;
      var vz = Math.cos(ang) * move * 3.4 * dt / 1000 - Math.sin(ang) * e.strafe * 1.4 * dt / 1000;
      // 敌人同样不能穿过实体掩体，且不设世界边界
      var er = resolveCollision(m.position.x + vx, m.position.z + vz, 0.5);
      m.position.x = er.x; m.position.z = er.z;

      e.walk += Math.abs(move) * dt * 0.012;
      m.userData.legL.rotation.x = Math.sin(e.walk) * 0.5;
      m.userData.legR.rotation.x = -Math.sin(e.walk) * 0.5;
      m.userData.gunPivot.rotation.x = 0;

      // 开火
      e.fireT -= dt;
      if (flash <= 0 && e.fireT <= 0 && dist < 34) {
        e.fireT = 900 + rnd() * 1400;
        if (rnd() < 0.72) {
          var from = new THREE.Vector3(m.position.x, 1.35, m.position.z);
          var to = new THREE.Vector3(px, 1.5, pz);
          var coverHit = lineBlocked(from, to, true);
          if (coverHit) spawnTracer(from, coverHit, '#ff8a5a');   // 子弹打在掩体上
          else { spawnTracer(from, to, '#ff8a5a'); hurtPlayer(T.enemyDmg || 18); }
        }
      }
    }
  }

  /* ---------- 玩家受伤 / 死亡 / 退出 ---------- */
  function hurtPlayer(d) {
    if (T.dead) return;
    var p = g('player');
    if (!p) return;
    // 护甲：每中一发消耗 1 点抵挡次数，伤害降到 35%；耗尽后恢复裸伤
    if (T.armorHp > 0) {
      T.armorHp--;
      d = Math.max(1, Math.round(d * 0.35));
      T.weaponTip = '护甲抵挡 · 剩余 ' + T.armorHp + ' 发'; T.weaponTipT = 850;
    }
    p.hp = Math.max(0, p.hp - d);
    T.player.hp = p.hp;
    T.hurtFlash = 280;
    if (g('beep')) g('beep')(120, 0.05, 'sawtooth', 0.05);
    if (p.hp <= 0) die();
  }
  function die() {
    if (T.dead) return;
    var p = g('player');
    if (p) { p.hp = 0; p.dead = true; p.deadT = 0; }
    T.player.hp = 0;
    T.dead = true; T.deadT = 0;
    T.paused = false; T.pauseSub = '';
    T.keys = {}; T.mouseDown = false; T.ads = false;
    T.lean = 0; T.leanTarget = 0;
    cursor(false);       // 阵亡后显示鼠标，方便选择「再来一局 / 退出到大厅」
    releaseLock();       // 释放指针锁定，且不再自动重锁
    if (g('SFX') && g('SFX').die) g('SFX').die();
  }
  function autoExit() {
    if (!T.dead) return;
    stop();
    if (g('exitTPS')) g('exitTPS')();
  }
  function handleDeathClick(x, y) {
    if (!T.dead) return false;
    for (var i = 0; i < T.deathBtns.length; i++) {
      var b = T.deathBtns[i];
      if (x >= b.r[0] && x <= b.r[0] + b.r[2] && y >= b.r[1] && y <= b.r[1] + b.r[3]) {
        b.cb(); return true;
      }
    }
    return false;
  }
  function drawDeathScreen(ctx, txt, rr) {
    var fade = Math.min(1, T.deadT / 700);
    rr(0, 0, VW, VH, 'rgba(14,4,4,' + (0.52 + 0.24 * fade).toFixed(2) + ')');
    var vg = ctx.createRadialGradient(VW / 2, VH / 2, 70, VW / 2, VH / 2, VH * 0.85);
    vg.addColorStop(0, 'rgba(96,14,10,0.32)'); vg.addColorStop(1, 'rgba(18,0,0,0.88)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
    txt('阵 亡', VW / 2, 178, '#e0563c', 54, 'center');
    txt('生命归零 · 战斗结束', VW / 2, 214, 'rgba(230,210,190,0.82)', 15, 'center');
    txt('击杀 ' + T.killCount + '   ·   存活 ' + (T.elapsed / 1000).toFixed(1) + ' 秒',
        VW / 2, 250, '#e8dcb0', 17, 'center');
    var defs = [
      ['再来一局', function () { start(T.weapon, T.loadout, T.mission); }],
      ['退出到大厅', function () { autoExit(); }]
    ];
    T.deathBtns = [];
    for (var i = 0; i < defs.length; i++) {
      var bx = VW / 2 - 190 + i * 200, by = 292, bw = 180, bh = 46;
      rr(bx, by, bw, bh, i === 1 ? 'rgba(78,28,22,0.94)' : 'rgba(28,50,30,0.94)');
      ctx.strokeStyle = 'rgba(190,140,110,0.62)'; ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      txt(defs[i][0], bx + bw / 2, by + 30, '#f0e2c8', 17, 'center');
      T.deathBtns.push({ r: [bx, by, bw, bh], cb: defs[i][1] });
    }
    txt('移动鼠标选择 · ' + Math.max(0, Math.ceil((8000 - T.deadT) / 1000)) + ' 秒后自动返回大厅',
        VW / 2, VH - 34, 'rgba(230,210,190,0.66)', 13, 'center');
  }

  /* ---------- 镜筒屏幕投影：准心跟着镜子一起动 ---------- */
  // 镜筒是相机子对象下的 3D 物体，开火后坐会把它抬走/甩偏。
  // 把镜筒中心与镜片边缘投影到 2D HUD 坐标系，十字线就能始终贴着镜片，
  // 同时 fire() 用同一个偏移补偿射线，做到「准心跟镜子走、弹着点也跟准心走」。
  function reticleScreen() {
    var fallback = { x: VW / 2, y: VH / 2, r: 30, offX: 0, offY: 0 };
    var s = T.viewGun && T.viewGun.userData.scope;
    if (!s || !T.camera) return fallback;
    T.camera.updateMatrixWorld(true);
    var cfg = GUN_CFG[T.weapon] || GUN_CFG.rifle;
    var tubeR = cfg.scope[1] * (T.gunScale || 1) * 0.82;
    var c = s.getWorldPosition(new THREE.Vector3());
    var edge = s.localToWorld(new THREE.Vector3(tubeR / (T.gunScale || 1), 0, 0));
    var pc = c.clone().project(T.camera), pe = edge.clone().project(T.camera);
    if (!isFinite(pc.x) || !isFinite(pc.y) || !isFinite(pe.x) || !isFinite(pe.y)) return fallback;
    var x = (pc.x * 0.5 + 0.5) * VW, y = (-pc.y * 0.5 + 0.5) * VH;
    var ex = (pe.x * 0.5 + 0.5) * VW, ey = (-pe.y * 0.5 + 0.5) * VH;
    var r = Math.sqrt((ex - x) * (ex - x) + (ey - y) * (ey - y)) * 0.92;
    // 只做兜底防飞屏，范围放宽到画面 30%，正常后坐时准心始终就是镜筒中心，
    // 不会被夹住而脱离镜片（这正是之前"十字叉没跟着镜子走"的观感来源）。
    var rawX = x, rawY = y;
    x = clamp(x, VW / 2 - VW * 0.30, VW / 2 + VW * 0.30);
    y = clamp(y, VH / 2 - VH * 0.30, VH / 2 + VH * 0.30);
    return { x: x, y: y, r: clamp(r, 14, 240), offX: x - VW / 2, offY: y - VH / 2,
             rawX: rawX, rawY: rawY };
  }

  /* ---------- HUD（画在 2D 覆盖层） ---------- */
  function drawHUD(ctx) {
    if (!T.active) return;
    var txt = function (s, x, y, c, size, align) {
      ctx.fillStyle = c || '#e8e0c0'; ctx.font = (size || 14) + 'px "Microsoft YaHei",sans-serif';
      ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(s, x, y);
    };
    var rr = function (x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };

    // 生命归零：死亡结算画面（可鼠标选择，8 秒后自动返回大厅）
    if (T.dead) { drawDeathScreen(ctx, txt, rr); return; }

    // 受伤红屏闪一下，给玩家明确的中弹反馈
    if (T.hurtFlash > 0) {
      var hf = T.hurtFlash / 280;
      var rg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.22, VW / 2, VH / 2, VH * 0.72);
      rg.addColorStop(0, 'rgba(150,20,14,0)');
      rg.addColorStop(1, 'rgba(160,22,14,' + (0.48 * hf).toFixed(3) + ')');
      ctx.fillStyle = rg; ctx.fillRect(0, 0, VW, VH);
    }

    // 腰射时每帧刷新「近 / 中 / 远」档位，让准心张开幅度与提示跟着目标距离走
    if (!T.ads && !T.canted) updateHipState();
    // 准心基准：开镜时来自镜筒 3D 投影，后坐力把镜子抬走时整体跟着走；
    // 腰射时固定在屏幕中心（仍是实际弹着点）。
    var rp = T.ads ? reticleScreen() : { x: VW / 2, y: VH / 2, r: 30, offX: 0, offY: 0 };
    var cx = rp.x, cy = rp.y, ar = rp.r;

    // 开镜：柔和暗角 + 镜内准心（十字线、刻度、红点、镜圈全部随镜筒移动）
    if (T.ads) {
      // 四周渐暗，中心（镜片区域）完全清晰
      var vg = ctx.createRadialGradient(cx, cy, ar * 0.9, cx, cy, VH * 0.78);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(0.32, 'rgba(0,0,0,0.10)');
      vg.addColorStop(1, 'rgba(0,0,0,0.68)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
      // 镜下缘细弧（贴合镜片边缘的极淡镜圈，不做大黑环遮挡）
      ctx.strokeStyle = 'rgba(140,180,160,0.20)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, ar + 4, 0, Math.PI * 2); ctx.stroke();
      // 镜内十字线：主线长度限制在镜片内 + 中心留空
      ctx.strokeStyle = 'rgba(18,30,24,0.92)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy - ar); ctx.lineTo(cx, cy - 6);
      ctx.moveTo(cx, cy + 6); ctx.lineTo(cx, cy + ar);
      ctx.moveTo(cx - ar, cy); ctx.lineTo(cx - 6, cy);
      ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + ar, cy);
      ctx.stroke();
      // 密位刻度：两格短横线，收在十字线内
      for (var mi = 1; mi <= 2; mi++) {
        var off = mi * ar * 0.42;
        ctx.beginPath();
        ctx.moveTo(cx - 3, cy + off); ctx.lineTo(cx + 3, cy + off);
        ctx.moveTo(cx - 3, cy - off); ctx.lineTo(cx + 3, cy - off);
        ctx.moveTo(cx + off, cy - 3); ctx.lineTo(cx + off, cy + 3);
        ctx.moveTo(cx - off, cy - 3); ctx.lineTo(cx - off, cy + 3);
        ctx.stroke();
      }
      // 中心红点（准心，位于镜片正中）
      ctx.fillStyle = 'rgba(220,70,48,0.95)';
      ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill();
      // 后坐位移可视化：镜筒被抬高/甩偏时，从屏幕中心到准心画一段淡色指示线
      if (Math.abs(rp.offX) > 3 || Math.abs(rp.offY) > 3) {
        ctx.strokeStyle = 'rgba(255,205,110,0.35)'; ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(VW / 2, VH / 2); ctx.lineTo(cx, cy); ctx.stroke();
        ctx.setLineDash([]);
      }
      // 装了倍镜就把倍率标在镜片下缘，8 倍镜开镜时一眼能确认是 8× 视野
      var zx = Math.max(1, (T.stats && T.stats.zoom) || 1);
      if (zx > 1) txt(zx + '× 倍镜', cx, cy + ar + 22, 'rgba(232,224,192,0.85)', 12, 'center');
    }

    // 准星（腰射）：后坐力 + 腰射精度 + 距离三档一起决定张开幅度，远距一眼看出会飘
    if (!T.ads && !T.canted) {
      var ht = HIP_TIERS[T.hipTier] || HIP_TIERS[0];
      var gap = 8 + T.recoil * 16 + T.kick * 10
              + (100 - T.hipPct) * 0.12 + T.hipTier * 7;
      var hc = ht.c;
      rr(cx - gap - 8, cy - 1, 7, 2, hc); rr(cx + gap + 1, cy - 1, 7, 2, hc);
      rr(cx - 1, cy - gap - 8, 2, 7, hc); rr(cx - 1, cy + gap + 1, 2, 7, hc);
      rr(cx - 1, cy - 1, 2, 2, '#e0523c');
      txt('腰射 ' + T.hipPct + '% · ' + ht.n + ' ' + Math.round(T.hipDist) + 'm' +
          (T.hipTier === 2 ? ' · 易脱靶' : ''),
          VW / 2, VH / 2 - 44, ht.c, 12, 'center');
    }
    // X 侧瞄：镭射点就是准心，抖动幅度由「据枪稳定性」决定
    if (T.canted) {
      // 侧瞄只保留中心红点，不再画外圈；深色底衬保证浅色天空/沙地上也看得清
      var lxp = cx + T.laserJitter.x * 620, lyp = cy - T.laserJitter.y * 620;
      var lc = (T.stats && T.stats.laserColor) || '#ff3b30';
      ctx.fillStyle = 'rgba(12,16,12,0.68)';
      ctx.beginPath(); ctx.arc(lxp, lyp, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = lc;
      ctx.beginPath(); ctx.arc(lxp, lyp, 2.6, 0, Math.PI * 2); ctx.fill();
      txt('X 侧瞄 · 镭射瞄准' + (modStat('canted') ? ' · 45° 倾斜座' : ''), VW / 2, VH / 2 - 44, '#9fe8a0', 14, 'center');
    }
    // 命中标记：打中人 = 白色，击杀 = 红色；爆头 8 根杠挤在一起，躯干 / 四肢 4 根杠
    if (T.hitMark > 0) {
      var kill = T.hitKill > 0;
      var hc = kill ? '#ff3b30' : '#ffffff';
      var bars = T.hitBars || 4, dense = bars > 4, per = Math.round(bars / 4);
      var r0 = kill ? (dense ? 10 : 14) : (dense ? 7 : 11);
      var ln = kill ? 6 : 5, step = dense ? 6.5 : 0, lw = kill ? 3 : 2.2;
      var barPath = function () {
        ctx.beginPath();
        for (var qx = -1; qx <= 1; qx += 2) {
          for (var qy = -1; qy <= 1; qy += 2) {
            for (var bj = 0; bj < per; bj++) {
              var a = r0 + bj * step, b = a + ln;
              ctx.moveTo(cx + qx * a, cy + qy * a);
              ctx.lineTo(cx + qx * b, cy + qy * b);
            }
          }
        }
      };
      ctx.lineCap = 'round';
      // 深色描边：白色反馈在天空/沙地等亮背景上也清晰
      ctx.strokeStyle = 'rgba(10,12,10,0.8)'; ctx.lineWidth = lw + 2.6; barPath(); ctx.stroke();
      ctx.strokeStyle = hc; ctx.lineWidth = lw; barPath(); ctx.stroke();
      ctx.lineCap = 'butt';
      var pn = PART_NAME[T.hitPart] || '', py1 = cy - 64;
      if (pn) { ctx.fillStyle = 'rgba(10,12,10,0.55)'; ctx.fillRect(cx - 36, py1 - 15, 72, 19); }
      txt(pn, cx, py1, hc, 13, 'center');
      if (kill) txt('击 杀', cx, cy - 88, hc, 17, 'center');
    }
    // 命中伤害数字：同样白 → 红
    if (T.hitDmgT > 0) {
      var da = Math.min(1, T.hitDmgT / 620);
      ctx.globalAlpha = da;
      txt('-' + T.hitDmg, cx + 26, cy - 24 - (1 - da) * 22,
          T.hitDmgKill ? '#ff3b30' : '#ffffff', 15, 'left');
      ctx.globalAlpha = 1;
    }

    // 血量（左下）
    var p = g('player');
    var hp = p ? p.hp : T.player.hp;
    rr(20, VH - 54, 220, 10, '#1a1410');
    rr(20, VH - 54, 220 * clamp(hp / 1000, 0, 1), 10, hp > 400 ? '#7fbf5a' : '#d0523c');
    txt('生命 ' + Math.max(0, Math.round(hp)), 20, VH - 62, '#e8e0c0', 13);
    // 出击装备（护甲 / 背包）与消耗品：随 mission 从大厅配装页带进 3D
    var gl2 = gearLabel() + '　血包 ' + T.medkits + '（F）· 弹夹 ' + T.mags + '（G）· 补给点空格开箱';
    ctx.font = '12px "Microsoft YaHei",sans-serif';
    rr(16, VH - 92, ctx.measureText(gl2).width + 12, 20, 'rgba(8,16,12,0.68)');
    txt(gl2, 20, VH - 78, '#bfe0a8', 12);

    // 弹药（右下）
    var w = weaponDef();
    txt((w.name || T.weapon), VW - 20, VH - 58, '#e8e0c0', 15, 'right');
    txt(magCount() + ' / ' + reserveCount(), VW - 20, VH - 34, magCount() > 0 ? '#f0e0a0' : '#d0523c', 26, 'right');

    // 出击配装（右下）：最多 2 把，两把都列出来、当前枪高亮
    if (T.loadout.length) {
      var W2 = g('WEAPONS') || {};
      var nm = function (k) { return W2[k] ? W2[k].name : k; };
      var line = '出击配装 ' + T.loadout.length + '/2  ·  ';
      for (var li = 0; li < T.loadout.length; li++) {
        line += (li === T.slot ? '【' : '') + (li + 1) + ' ' + nm(T.loadout[li]) + (li === T.slot ? '】' : '') + '  ';
      }
      line += '· 1/2 或滚轮换枪';
      ctx.font = '12px "Microsoft YaHei",sans-serif';
      var blw = ctx.measureText(line).width + 16;
      rr(VW - 20 - blw, VH - 86, blw, 20, 'rgba(160,110,40,0.78)');
      txt(line, VW - 28, VH - 72, '#fff0c0', 12, 'right');
    }
    if (T.stats) {
      txt('开镜 ' + modStat('ads') + ' · 稳定 ' + modStat('stab') + ' · 据枪 ' + modStat('hold') +
          ' · 精度 ' + modStat('acc') + ' · 腰射 ' + hipAccuracy() + '%' +
          ' · 镭射 ' + (modStat('laser') ? '已装' : '未装'),
          VW - 20, VH - 104, 'rgba(154,176,138,0.85)', 11, 'right');
    }
    if (T.reloadT > 0) {
      var rprog = T.reloadTotal > 0 ? clamp(1 - T.reloadT / T.reloadTotal, 0, 1) : 0;
      var rbw = 180, rbx = VW / 2 - rbw / 2, rby = VH / 2 + 82;
      txt('换弹中…', VW / 2, VH / 2 + 70, '#f0c060', 16, 'center');
      rr(rbx, rby, rbw, 6, 'rgba(4,8,6,0.65)');
      rr(rbx, rby, rbw * rprog, 6, '#e0bd3e');
    }
    if (T.inspecting > 0) txt('检视武器', VW / 2, VH / 2 + 70, '#c9d6b0', 16, 'center');
    if (T.classicInspect > 0) {
      var cp = 1 - T.classicInspect / 4200;
      var clabel = cp < 0.28 ? '查看左侧' : cp < 0.56 ? '查看右侧' : cp < 0.82 ? '拉动枪栓' : '检视完毕';
      txt('经典检视 · ' + clabel, VW / 2, VH / 2 + 70, '#c9d6b0', 16, 'center');
    }

    // 击杀 / 复活桩 / 视角提示
    txt('击杀 ' + T.killCount, 20, 30, '#e0a04a', 15);
    var spLeft = 0;
    for (var spi = 0; spi < T.spires.length; spi++) if (T.spires[spi].alive) spLeft++;
    txt('复活桩 ' + spLeft + '/' + T.spires.length + ' · 敌军 ' + aliveEnemyCount() + '/' + T.maxEnemies +
        ' · 每座 3 秒增援（打掉桩可停刷）', 20, 52, spLeft ? '#e0805a' : '#9fc08a', 12);
    txt(T.firstPerson ? '第一人称' : '越肩视角', VW - 20, 30, '#8fd8a0', 13, 'right');
    // 出击任务（关卡 / 难度 / 模式）：所有战斗入口统一为越肩 3D 后，仍能看出自己从哪张地图进来
    var dif = (g('DIFFS') && g('DIFFS')[T.mission.diff]) ? g('DIFFS')[T.mission.diff].name : '';
    txt((T.mission.label || '自由出击') + (dif ? ' · ' + dif : '') +
        (T.mission.fun ? ' · 跑酷' : '') + (T.mission.duel ? ' · 1V1' : ''),
        VW - 20, 52, '#e0c890', 12, 'right');
    if (T.viewTipT > 0) txt(T.viewTip, VW / 2, 60, '#e8e0c0', 20, 'center');
    if (T.weaponTipT > 0) txt(T.weaponTip, VW / 2, 88, '#f0c060', 16, 'center');
    // 开箱结果（绿色，区别于拾取提示的黄色）
    if (T.crateMsgT > 0) txt(T.crateMsg, VW / 2, 116, '#9fe8a0', 16, 'center');
    // 站在补给点上：给出开箱指引与冷却，箱子始终留在地上继续旋转
    if (T.crateNear && !T.paused) {
      var cn = T.crateNear;
      rr(VW / 2 - 310, VH / 2 + 128, 620, 34, 'rgba(8,20,14,0.74)');
      txt(cn.openT > 0
            ? '物资箱冷却 ' + (cn.openT / 1000).toFixed(1) + 's · 站在上面等一下再跳（箱子不会消失）'
            : '站在补给点上 · 空格跳跃开启物资箱（枪 / 护甲 / 子弹 / 血包 / 弹夹）',
          VW / 2, VH / 2 + 150, '#ffd890', 14, 'center');
    }
    if (Math.abs(T.lean) > 0.06) {
      txt(T.lean < 0 ? '◀ 左侧探头' : '右侧探头 ▶', VW / 2, VH - 40, '#9fd8b0', 15, 'center');
    }

    if (!T.paused) {
      var hint = T.pointerLocked
        ? 'WASD 无限制移动 · Shift 疾跑 · 空格跳跃 · Q/E 探头 · T 视角 · 鼠标 360° · 右键开镜 · 左键开火 · R 换弹 · V/J 检视 · X 侧瞄 · ESC 暂停'
        : (T.lockBlocked
          ? '鼠标顶住画面边缘可 360° 持续旋转 · 按 ESC 暂停并显示鼠标 · 左键开火 · 右键开镜'
          : '鼠标顶住画面边缘可 360° 持续旋转 · 点击画面重试锁定 · 按 ESC 暂停并显示鼠标 · 左键开火 · 右键开镜');
      txt(hint, VW / 2, VH - 14, 'rgba(230,224,200,0.55)', 11, 'center');
      // 指针未锁定：只在开局数秒给出醒目说明，之后仅保留底部小字，避免黄字长期压住准心
      if (!T.pointerLocked && T.lockHintT > 0) {
        var fade = Math.min(1, T.lockHintT / 1200);
        rr(VW / 2 - 285, VH / 2 + 42, 570, 54, 'rgba(6,14,10,' + (0.62 * fade).toFixed(2) + ')');
        var warn = 'rgba(240,208,112,' + (0.9 * fade).toFixed(2) + ')';
        if (T.lockBlocked) {
          txt('当前环境无法锁定指针 · 鼠标顶住画面边缘可继续 360° 旋转', VW / 2, VH / 2 + 62, warn, 15, 'center');
          txt('在浏览器新标签页打开可获得完整鼠标锁定', VW / 2, VH / 2 + 84,
            'rgba(230,224,200,' + (0.7 * fade).toFixed(2) + ')', 12, 'center');
        } else {
          txt('点击画面锁定鼠标 · 或把鼠标移到画面边缘持续旋转', VW / 2, VH / 2 + 68, warn, 15, 'center');
        }
      }
    } else {
      drawPauseMenu(ctx, txt, rr);
    }
  }

  // 暂停菜单（鼠标选择），含武器选择子页
  function drawPauseMenu(ctx, txt, rr) {
    rr(0, 0, VW, VH, 'rgba(4,8,6,0.66)');
    rr(VW / 2 - 150, 92, 300, 58, 'rgba(10,20,12,0.92)');
    txt(T.pauseSub === 'weapon' ? '武 器 选 择' : (T.pauseSub === 'gear' ? '装 备 配 置' : '战 术 暂 停'),
        VW / 2, 132, '#e8dcb0', 26, 'center');

    var defs;
    if (T.pauseSub === 'weapon') {
      defs = [];
      for (var wi = 0; wi < T.loadout.length; wi++) {
        (function (idx) {
          var wname = (g('WEAPONS') && g('WEAPONS')[T.loadout[idx]]) ? g('WEAPONS')[T.loadout[idx]].name : T.loadout[idx];
          defs.push([(idx + 1) + '  ' + wname + (idx === T.slot ? '  ✔ 当前' : ''), function () {
            selectWeapon(idx); T.pauseSub = ''; resume();
          }]);
        })(wi);
      }
      defs.push(['← 返回', function () { T.pauseSub = ''; }]);
    } else if (T.pauseSub === 'gear') {
      // 3D 内装备配置：护甲 4 档 + 武器背包 4 档，点完即时生效并写回大厅配装存档
      defs = [];
      var AD = g('ARMOR_DEFS') || {};
      var ao = [0, 1, 2, 3], bo = [0, 2, 4, 6];
      for (var ai = 0; ai < ao.length; ai++) {
        (function (v) {
          defs.push([(v ? (AD[v] ? AD[v].name : '护甲') : '无护甲') + (v ? ' · 挡 ' + (AD[v] ? AD[v].blocks : 5) + ' 发' : '') +
                     (T.armor === v ? '  ✔' : ''), function () { setGear(v, null); }]);
        })(ao[ai]);
      }
      for (var bi2 = 0; bi2 < bo.length; bi2++) {
        (function (v) {
          defs.push([v + ' 级武器背包 · ' + (2 + v * 2) + ' 格' + (T.bagLv === v ? '  ✔' : ''),
                     function () { setGear(null, v); }]);
        })(bo[bi2]);
      }
      defs.push(['← 返回', function () { T.pauseSub = ''; }]);
    } else {
      defs = [
        ['继续游戏', function () { resume(); }],
        ['选择武器（当前：' + ((g('WEAPONS') && g('WEAPONS')[T.weapon]) ? g('WEAPONS')[T.weapon].name : T.weapon) + '）', function () { T.pauseSub = 'weapon'; }],
        ['装备配置（' + gearLabel() + '）', function () { T.pauseSub = 'gear'; }],
        ['切换视角（' + (T.firstPerson ? '第一人称' : '越肩') + '）', function () { toggleView(); }],
        ['重新开始', function () { start(T.weapon, T.loadout, T.mission); }],
        ['退出到大厅', function () { stop(); if (g('exitTPS')) g('exitTPS')(); }]
      ];
    }
    T.pauseBtns = [];
    // 选枪 / 装备页项目多，用两列紧凑布局；其余菜单保持单列
    var twoCol = (T.pauseSub === 'weapon' || T.pauseSub === 'gear') && defs.length > 6;
    var bw = twoCol ? 250 : 300, bh = twoCol ? 38 : 42, by = 168;
    var stepY = twoCol ? 46 : 50;
    var cols = twoCol ? 2 : 1;
    var rows = Math.ceil(defs.length / cols);
    var totalW = cols * bw + (cols - 1) * 16;
    var startX = VW / 2 - totalW / 2;
    for (var i = 0; i < defs.length; i++) {
      var col = twoCol ? Math.floor(i / rows) : 0;
      var row = twoCol ? i % rows : i;
      var bx = startX + col * (bw + 16);
      var y = by + row * stepY;
      var isExit = !T.pauseSub && i === defs.length - 1;
      rr(bx, y, bw, bh, isExit ? 'rgba(70,28,22,0.92)' : 'rgba(20,34,22,0.92)');
      ctx.strokeStyle = 'rgba(120,170,110,0.55)'; ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, y + 0.5, bw - 1, bh - 1);
      txt(defs[i][0], bx + bw / 2, y + (twoCol ? 26 : 28), isExit ? '#e0a090' : '#d8e4c0', twoCol ? 14 : 16, 'center');
      T.pauseBtns.push({ r: [bx, y, bw, bh], cb: defs[i][1] });
    }
    txt('移动鼠标选择菜单项 · 按 ESC 继续游戏', VW / 2, VH - 30, 'rgba(230,224,200,0.6)', 12, 'center');
  }

  function frame(dt, ctx) {
    if (!T.active) return;
    if (T.dead) {
      // 阵亡：冻结战斗逻辑，镜头缓缓侧倒，显示结算画面，8 秒后自动退出到大厅
      T.deadT += dt;
      if (T.hurtFlash > 0) T.hurtFlash = Math.max(0, T.hurtFlash - dt);
      T.camera.rotation.z = -smooth(Math.min(1, T.deadT / 1400)) * 0.28;
      T.renderer.render(T.scene, T.camera);
      if (ctx) drawHUD(ctx);
      if (T.deadT > 8000) autoExit();
      return;
    }
    update(dt);
    T.renderer.render(T.scene, T.camera);
    if (ctx) drawHUD(ctx);
  }

  global.TPS3D = {
    ready: false, active: false,
    init: init,
    start: start,
    stop: stop,
    frame: frame,
    pause: pause,
    resume: resume,
    togglePause: togglePause,
    handlePauseClick: handlePauseClick,
    handleDeathClick: handleDeathClick,
    toggleView: toggleView,
    toggleCanted: toggleCanted,
    selectWeapon: selectWeapon,
    cycleWeapon: cycleWeapon,
    get isReady() { return T.ready; },
    get isActive() { return T.active; },
    get isPaused() { return T.paused; },
    get isDead() { return T.dead; },
    get isFirstPerson() { return T.firstPerson; }
  };
  Object.defineProperty(global.TPS3D, 'ready', { get: function () { return T.ready; } });
  Object.defineProperty(global.TPS3D, 'active', { get: function () { return T.active; } });
  // 调试接口（供自动化测试）
  global.TPS3D._debug = {
    // 人物模型自检：圆润构件数、部位标记分布、命中盒与几何体缓存（视觉改造回归用）
    modelInfo: function () {
      var m = T.bodyMesh; if (!m) return null;
      var roundSet = Object.keys(ROUND_GEO).map(function (k) { return ROUND_GEO[k]; });
      var out = { meshes: 0, parts: { head: 0, body: 0, limb: 0 },
                  rounded: 0, spheres: 0, cylinders: 0, hitBoxes: 0,
                  geoCache: roundSet.length, materials: (m.userData.flashMats || []).length };
      m.traverse(function (o) {
        if (!o.isMesh) return;
        out.meshes++;
        var p = o.userData && o.userData.part;
        if (p && out.parts[p] != null) out.parts[p]++;
        var t = o.geometry && o.geometry.type;
        if (o.material && o.material.colorWrite === false) out.hitBoxes++;
        else if (roundSet.indexOf(o.geometry) >= 0) out.rounded++;
        if (t === 'SphereGeometry') out.spheres++;
        if (t === 'CylinderGeometry') out.cylinders++;
      });
      return out;
    },
    look: function (dx, dy) { T.player.yaw += dx * 0.0026; T.player.pitch -= dy * 0.0022; },
    fire: fire,
    reload: startReload,
    canted: toggleCanted,
    refreshMods: refreshMods,
    setMod: function (wk, slot, idx) {
      var M = g('gunMods'); if (!M) return false;
      if (!M[wk]) M[wk] = {};
      M[wk][slot] = idx;
      var save = g('saveGunMods'); if (save) save();
      if (wk === T.weapon) refreshMods();
      return true;
    },
    classicInspect: startClassicInspect,
    toggleView: toggleView,
    selectWeapon: selectWeapon,
    cycleWeapon: cycleWeapon,
    // 复活桩调试接口（回归测试用）
    spawnSpires: function (states) { spawnSpires(T.player.x, T.player.z, true, states); return T.spires.length; },
    damageSpire: function (i, dmg) { var s = T.spires[i]; if (!s) return false; damageSpire(s, dmg == null ? 1000 : dmg); return true; },
    spireTick: function (dt) { updateSpires(dt == null ? SPIRE_INTERVAL : dt); return T.spireSpawned; },
    movePlayer: function (x, z) { T.player.x = x; T.player.z = z; return true; },
    viewSpire: function (i, dist) {
      var s = T.spires[i]; if (!s) return false;
      var d = dist || 9, a = rnd() * Math.PI * 2;
      T.player.x = s.x + Math.sin(a) * d; T.player.z = s.z + Math.cos(a) * d;
      var dx = s.x - T.player.x, dz = s.z - T.player.z;
      T.player.yaw = Math.atan2(dx, -dz); T.player.pitch = -0.03;
      return true;
    },
    pause: pause,
    resume: resume,
    togglePause: togglePause,
    clickPause: handlePauseClick,
    enemyInfo: function () {
      return T.enemies.map(function (e) {
        return { hp: Math.round(e.hp), dead: e.dead, x: +e.mesh.position.x.toFixed(2), z: +e.mesh.position.z.toFixed(2), hitT: Math.round(e.hitT), fromSpire: e.fromSpire || 0 };
      });
    },
    // 确定性击杀（回归测试用）：走与真实命中完全相同的 damageEnemy 路径，保证会掉落子弹包
    killEnemy: function (i) {
      var e = T.enemies[i || 0]; if (!e || e.dead) return false;
      return damageEnemy(e, 999, null, e.mesh.position.clone().setY(1.2));
    },
    // 三段部位伤害验证：走与真实命中相同的 damageEnemy 路径
    hitPart: function (i, part, dmg) {
      var e = T.enemies[i || 0]; if (!e) return null;
      e.hp = e.maxHp; e.dead = false; e.hitT = 0; e.flashKill = false;
      damageEnemy(e, dmg == null ? 20 : dmg,
        { userData: { part: part || 'body' } }, e.mesh.position.clone().setY(1.2));
      return { part: T.hitPart, dmg: T.hitDmg, bars: T.hitBars,
               hp: Math.round(e.hp), dead: e.dead, kill: T.hitKill > 0 };
    },
    partInfo: function () {
      return { part: T.hitPart, bars: T.hitBars, dmg: T.hitDmg,
               kill: T.hitKill > 0, color: T.hitKill > 0 ? 'red' : 'white',
               mark: Math.round(T.hitMark) };
    },
    // 固定一次命中反馈，供截图对比白色 / 红色与 8 杠 / 4 杠
    showHit: function (part, kill, dmg) {
      var e = T.enemies[0]; if (!e) return null;
      e.hp = kill ? 1 : e.maxHp; e.dead = false; e.hitT = 0;
      damageEnemy(e, kill ? 999 : (dmg == null ? 20 : dmg),
        { userData: { part: part || 'body' } }, e.mesh.position.clone().setY(1.2));
      T.hitMark = 100000; T.hitKill = kill ? 100000 : 0; T.hitDmgT = 100000;
      if (kill) T.hitDmgKill = true;
      return partInfo();
    },
    setPlayerPos: function (x, z) { T.player.x = x; T.player.z = z; },
    pickupInfo: function () {
      return T.pickups.map(function (p) {
        return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), life: 0,
                 roll: p.roll, takes: p.takes, opens: p.opens,
                 takeT: Math.round(p.takeT), openT: Math.round(p.openT),
                 rot: +p.mesh.rotation.y.toFixed(3) };
      });
    },
    // 物资点 / 装备 / 画质：CDP 回归用的确定性接口
    setCrateRoll: function (v) { T.crateRoll = v == null ? -1 : +v; return T.crateRoll; },
    freezeEnemies: function (v) { T.testFreeze = !!v; return T.testFreeze; },
    crateNear: function () { return !!T.crateNear; },
    grabCrate: function (i) { var p = T.pickups[i || 0]; return p ? grabCrate(p) : null; },
    openCrate: function (i) { return openCrate(T.pickups[i || 0]); },
    grantLoot: function (k) { return grantLoot(k); },
    setGear: function (a, b) { return setGear(a, b); },
    useMedkit: useMedkit, useMag: useMag,
    quality: function () { return T.quality; },
    gear: function () {
      return { armor: T.armor, armorHp: T.armorHp, bag: T.bagLv, bagCap: T.bagCap,
               medkits: T.medkits, mags: T.mags, crateMsg: T.crateMsg,
               crateMsgT: Math.round(T.crateMsgT), maxCrates: MAX_CRATES };
    },
    aimAtEnemy: function (i) {
      var e = T.enemies[i || 0]; if (!e || e.dead) return false;
      var p = e.mesh.position;
      T.player.yaw = Math.atan2(p.x - T.player.x, -(p.z - T.player.z));
      T.player.pitch = Math.atan2(1.15 - 1.62, Math.sqrt((p.x - T.player.x) * (p.x - T.player.x) + (p.z - T.player.z) * (p.z - T.player.z)));
      // 迭代修正越肩相机偏移；dt=0 时后坐力不会衰减，先暂存清零避免每次 update 叠加抬头
      var sk = T.kick, sr = T.recoil, ss = T.kickSide;
      T.kick = 0; T.recoil = 0; T.kickSide = 0;
      for (var it = 0; it < 12; it++) {
        update(0);
        var cp = new THREE.Vector3(); T.camera.getWorldPosition(cp);
        var want = new THREE.Vector3(p.x, 1.15, p.z).sub(cp).normalize();
        var cur = new THREE.Vector3(); T.camera.getWorldDirection(cur);
        T.player.yaw += Math.atan2(want.x, -want.z) - Math.atan2(cur.x, -cur.z);
        T.player.pitch += Math.asin(clamp(want.y, -1, 1)) - Math.asin(clamp(cur.y, -1, 1));
      }
      update(0);
      T.kick = sk; T.recoil = sr; T.kickSide = ss;
      return true;
    },
    inspect: function () { T.inspecting = 1600; },
    tick: function (dt) { update(dt == null ? 16 : dt); },
    aimCheck: function (i) {
      var e = T.enemies[i || 0]; if (!e) return null;
      var cp = new THREE.Vector3(); T.camera.getWorldPosition(cp);
      var cd = new THREE.Vector3(); T.camera.getWorldDirection(cd);
      var want = e.mesh.position.clone().setY(1.15).sub(cp).normalize();
      var hits = new THREE.Raycaster(cp, cd, 0, 600).intersectObjects([e.mesh], true);
      return { dot: +cd.dot(want).toFixed(4), hit: hits.length > 0, dist: +cp.distanceTo(e.mesh.position).toFixed(1), camY: +cp.y.toFixed(2), enemyY: +e.mesh.position.y.toFixed(2) };
    },
    ads: function (v) { T.ads = !!v; },
    // 腰射三步验证：刷新档位 / 连发测试重置 / 把敌人摆到指定距离
    hipState: function () {
      updateHipState();
      return { pct: T.hipPct, tier: T.hipTier, name: HIP_TIERS[T.hipTier].n,
               dist: +T.hipDist.toFixed(1),
               muls: [0, 1, 2].map(function (t) { return +hipSpreadMul(t).toFixed(3); }) };
    },
    resetShot: function () { T.fireT = 0; T.recoil = 0; T.kick = 0; T.kickSide = 0; },
    setAmmo: function (mag, reserve) { T.ammo = mag; if (reserve != null) T.reserve = reserve; },
    hideHint: function () { T.lockHintT = 0; },
    setEnemyDist: function (i, d) {
      var e = T.enemies[i || 0]; if (!e) return false;
      var cp = new THREE.Vector3(); T.camera.getWorldPosition(cp);
      var fw = new THREE.Vector3(); T.camera.getWorldDirection(fw); fw.y = 0; fw.normalize();
      e.mesh.position.set(cp.x + fw.x * d, 0, cp.z + fw.z * d);
      e.mesh.rotation.y = Math.atan2(cp.x - e.mesh.position.x, -(cp.z - e.mesh.position.z));
      e.mesh.updateMatrixWorld(true);       // 冻结帧循环时射线仍要打到新位置
      e.dead = false; e.hp = e.maxHp; e.hitT = 0;
      return true;
    },
    // 固定一个后坐姿态，供截图对比枪模型/准心位移
    pose: function (kick, side, flashMs) {
      T.kick = kick == null ? 1 : kick;
      T.kickSide = side || 0;
      T.flashT = flashMs == null ? 100000 : flashMs;
    },
    // 模拟「浏览器 ESC 强制解锁指针」：测试 pointerlockchange 兜底暂停用
    simulateEscUnlock: function () { T.pointerLocked = true; document.dispatchEvent(new Event('pointerlockchange')); },
    move: function (code, v) { T.keys[code] = !!v; },
    lean: function (dir) { T.leanTarget = dir < 0 ? -1 : (dir > 0 ? 1 : 0); },
    hurt: function (n) { hurtPlayer(n == null ? 18 : n); },
    setPos: function (x, z) { T.player.x = x; T.player.z = z; updateArena(); },
    collideAt: function (x, z, r) { return !!collideAt(x, z, r); },
    obstacleInfo: function () {
      return T.obstacles.map(function (o) {
        return { x: +o.x.toFixed(1), z: +o.z.toFixed(1), hw: o.hw, hd: o.hd, recycle: o.recycle };
      });
    },
    clearObstacles: function () { T.obstacles.length = 0; },
    solid: function (v) { T.obstaclesOn = !!v; },
    lineBlocked: function (a, b) {
      return !!lineBlocked(new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2]));
    },
    deathClick: handleDeathClick,
    state: function () {
      return {
        active: T.active, yaw: T.player.yaw, pitch: T.player.pitch,
        x: T.player.x, z: T.player.z, y: +T.player.y.toFixed(3),
        vy: +T.player.vy.toFixed(3), onGround: T.player.onGround,
        kick: +T.kick.toFixed(3), recoil: +T.recoil.toFixed(3),
        kickSide: +T.kickSide.toFixed(3), flashT: Math.round(T.flashT),
        lastMoveT: T.lastMoveT, gunScale: +T.gunScale.toFixed(3),
        flashVisible: !!(T.viewGun && T.viewGun.userData.flash && T.viewGun.userData.flash.visible),
        viewGunVisible: !!(T.viewGun && T.viewGun.visible),
        bodyVisible: !!(T.bodyMesh && T.bodyMesh.visible),
        zoom: Math.max(1, (T.stats && T.stats.zoom) || 1),
        adsFov: +clamp(60 / Math.max(1, (T.stats && T.stats.zoom) || 1), 8, 46).toFixed(2),
        cameraFov: T.camera ? +T.camera.fov.toFixed(2) : 0,
        worldGun: (function () {
          var wg = T.bodyMesh && T.bodyMesh.userData.worldGun;
          if (!wg) return null;
          var u = wg.userData;
          return { zoom: u.scopeZoom, tubeLen: u.tubeLen, muzzleX: u.muzzleX,
                   children: wg.children.length, flash: !!u.flash.visible, parts: u.parts };
        })(),
        reticle: (function () { var r = reticleScreen(); return [Math.round(r.x), Math.round(r.y), Math.round(r.r)]; })(),
        reticleRaw: (function () { var r = reticleScreen(); return [Math.round(r.rawX), Math.round(r.rawY)]; })(),
        rec: (function () { var c = gunRec(); return { k: c.k, rise: c.rise, rec: c.rec, flash: c.flash }; })(),
        ads: T.ads, adsBlend: +T.adsBlend.toFixed(3), adsTau: T.adsTau || 0,
        hip: { pct: T.hipPct, tier: T.hipTier, name: HIP_TIERS[T.hipTier].n,
               dist: +T.hipDist.toFixed(1), mul: +hipSpreadMul(T.hipTier).toFixed(3),
               muls: [0, 1, 2].map(function (t) { return +hipSpreadMul(t).toFixed(3); }),
               spreadHip: +(weaponDef().spread * 0.25 * gunRec().spread * hipSpreadMul(T.hipTier)).toFixed(5),
               spreadAds: +(weaponDef().spread * 0.10 * gunRec().spread).toFixed(5) },
        canted: T.canted, cantedT: +T.cantedT.toFixed(3),
        laser: modStat('laser'), laserHit: T.laserHit,
        laserBeam: !!(T.worldLaser && T.worldLaser.beam.visible) ||
                   !!(T.viewGun && T.viewGun.userData.laserBeam && T.viewGun.userData.laserBeam.visible),
        worldLaser: !!(T.worldLaser && T.worldLaser.beam.visible),
        stats: T.stats ? { ads:modStat('ads'), stab:modStat('stab'), hold:modStat('hold'), mob:modStat('mob'),
                           acc:modStat('acc'), dmg:modStat('dmg'), reload:modStat('reload'),
                           hip:modStat('hip'), hipPct:hipAccuracy(),
                           zoom:T.stats.zoom, riser:T.stats.riser, laser:modStat('laser') } : null,
        modParts: (function () {
          var u = T.viewGun && T.viewGun.userData, m = u && u.modParts;
          return m ? { rear:m.rear.visible, fore:m.fore.visible, barrel:m.barrel.visible,
                       stock:m.stock.visible, riser:m.riser.visible, laser:m.laser.visible,
                       scopeZ:+m.scope.scale.z.toFixed(3), scopeY:+m.scope.position.y.toFixed(3) } : null;
        })(),
        gunRotX: T.viewGun ? +T.viewGun.rotation.x.toFixed(3) : 0,
        gunRotY: T.viewGun ? +T.viewGun.rotation.y.toFixed(3) : 0,
        gunRotZ: T.viewGun ? +T.viewGun.rotation.z.toFixed(3) : 0,
        gunY: T.viewGun ? +T.viewGun.position.y.toFixed(3) : 0,
        gunZ: T.viewGun ? +T.viewGun.position.z.toFixed(3) : 0,
        reloadTotal: Math.round(T.reloadTotal),
        magDrop: (T.viewGun && T.viewGun.userData.mag && T.viewGun.userData.magHome)
          ? +(T.viewGun.userData.magHome.y - T.viewGun.userData.mag.position.y).toFixed(3) : 0,
        boltZ: (T.viewGun && T.viewGun.userData.bolt) ? +T.viewGun.userData.bolt.position.z.toFixed(3) : 0,
        lookPending: [+T.lookDX.toFixed(2), +T.lookDY.toFixed(2)],
        edge: [+T.edgeX.toFixed(2), +T.edgeY.toFixed(2)],
        camDistT: +T.camDistT.toFixed(3),
        gunParts: T.viewGun ? T.viewGun.children.length : 0,
        muzzleZ: T.viewGun && T.viewGun.userData.muzzle
          ? +T.viewGun.userData.muzzle.getWorldPosition(new THREE.Vector3()).z.toFixed(3) : 0,
        paused: T.paused, firstPerson: T.firstPerson,
        dead: T.dead, deadT: Math.round(T.deadT), hp: T.player.hp,
        hurtFlash: Math.round(T.hurtFlash),
        lean: +T.lean.toFixed(3), leanTarget: T.leanTarget,
        walkPhase: +T.walkPhase.toFixed(2), moveAmt: +T.moveAmt.toFixed(3),
        obstacles: T.obstacles.length, deathBtns: T.deathBtns.length,
        enemies: T.enemies.length, kills: T.killCount,
        spires: T.spires.map(function (s) {
          return { id: s.id, x: +s.x.toFixed(1), z: +s.z.toFixed(1), alive: s.alive,
                   hp: Math.round(s.hp), t: Math.round(s.t) };
        }),
        spireSpawned: T.spireSpawned, spireCount: T.spires.length, maxEnemies: T.maxEnemies,
        mission: T.mission, enemyHp: T.enemyHp, enemyDmg: +T.enemyDmg.toFixed(2),
        pickups: T.pickups.length, reserve: reserveCount(),
        quality: T.quality,
        gear: { armor: T.armor, armorHp: T.armorHp, bag: T.bagLv, bagCap: T.bagCap,
                medkits: T.medkits, mags: T.mags },
        crateNear: !!T.crateNear, crateMsg: T.crateMsg,
        hitMark: Math.round(T.hitMark), hitKill: Math.round(T.hitKill), hitDmg: T.hitDmg,
        hitPart: T.hitPart, hitBars: T.hitBars, hitColor: T.hitKill > 0 ? 'red' : 'white',
        bloods: T.bloods.length, pointerLocked: T.pointerLocked,
        lockBlocked: !!T.lockBlocked, lockFails: T.lockFails || 0, lockHintT: Math.round(T.lockHintT || 0),
        relockTries: T.relockTries || 0, relockPending: !!T.relockTimer,
        mag: magCount(), reloadT: Math.round(T.reloadT), inspecting: Math.round(T.inspecting),
        classicInspect: Math.round(T.classicInspect), pauseBtns: T.pauseBtns.length,
        weapon: T.weapon, slot: T.slot, loadout: T.loadout.slice(), scopeY: T.scopeY,
        pauseSub: T.pauseSub,
        camPos: [+T.camera.position.x.toFixed(2), +T.camera.position.y.toFixed(2), +T.camera.position.z.toFixed(2)],
        camRoll: +T.camera.rotation.z.toFixed(3),
        camDir: (function () {
          var v = new THREE.Vector3(0, 0, -1).applyQuaternion(T.camera.quaternion);
          return [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
        })(),
        groundPos: T.ground ? [+T.ground.position.x.toFixed(1), +T.ground.position.z.toFixed(1)] : null,
        bodyLegL: T.bodyMesh ? +T.bodyMesh.userData.legL.rotation.x.toFixed(3) : 0,
        bodyLegR: T.bodyMesh ? +T.bodyMesh.userData.legR.rotation.x.toFixed(3) : 0,
        bodyArmL: T.bodyMesh ? +T.bodyMesh.userData.armL.rotation.x.toFixed(3) : 0,
        bodyY: T.bodyMesh ? +T.bodyMesh.position.y.toFixed(3) : 0
      };
    }
  };
})(window);
