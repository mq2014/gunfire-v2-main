/* ============================================================
 * battle3d.js — 枪林弹雨 V2 · Three.js 3D 战斗渲染层
 *
 * 设计原则：
 *   1. 只读游戏全局状态（player / enemies / tiles / bullets ...），不修改任何逻辑
 *   2. 双 canvas 叠加：3D 层绘制战场，原 2D 层绘制 HUD / 菜单 / 按钮命中
 *   3. 屏幕坐标映射与原 2D 一致：screenX = worldX - cam.x，screenY = worldY - cam.y
 *      （Three.js 中 y 轴向上，因此 threeY = -(worldY)）
 *   4. 全部实体对象池化，地形用 InstancedMesh，避免每帧 GC
 * ============================================================ */
(function (global) {
  'use strict';

  var THREE = global.THREE;
  if (!THREE) {
    global.Battle3D = {
      ready: false, enabled: false,
      init: function () {}, render: function () {}, toggle: function () { return false; }
    };
    return;
  }

  var VW = 960, VH = 540, TILE = 20, COLS = 230, ROWS = 27;

  var B = {
    ready: false,
    enabled: true,
    renderer: null, scene: null, camera: null,
    mats: {},
    terrain: {},
    bg: {},
    skyTex: null, farTex: null, nearTex: null,
    soldiers: [], bullets: [], drops: [],
    particles: null, particleCap: 600,
    props: {},
    lastC0: -999, lastC1: -999, lastTiles: null, lastTH: null,
    dummy: new THREE.Object3D(),
    col: new THREE.Color()
  };

  /* ---------- 小工具 ---------- */
  function g(name) { return global[name]; }

  function place(mesh, i, x, y, z, sx, sy, sz) {
    B.dummy.position.set(x, y, z);
    B.dummy.rotation.set(0, 0, 0);
    B.dummy.scale.set(sx, sy, sz);
    B.dummy.updateMatrix();
    mesh.setMatrixAt(i, B.dummy.matrix);
  }

  function getPool(arr, i, factory) {
    if (!arr[i]) { arr[i] = factory(); B.scene.add(arr[i]); }
    return arr[i];
  }

  function lambert(color) { return new THREE.MeshLambertMaterial({ color: color }); }

  /* ---------- 背景纹理（天空 / 远山 / 近山） ---------- */
  function makeSkyTexture(TH) {
    var c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    var x = c.getContext('2d');
    var grad = x.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, TH.sky1 || '#0c1a12');
    grad.addColorStop(0.62, TH.sky2 || '#1c3a22');
    grad.addColorStop(1, TH.hillFar || '#16361e');
    x.fillStyle = grad; x.fillRect(0, 0, 1024, 512);
    for (var i = 0; i < 90; i++) {
      var a = 0.15 + Math.random() * 0.55;
      x.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
      var s = Math.random() < 0.15 ? 2 : 1;
      x.fillRect(Math.random() * 1024, Math.random() * 250, s, s);
    }
    var t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }

  function makeHillsTexture(TH, color, base, amp) {
    var c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    var x = c.getContext('2d');
    x.clearRect(0, 0, 1024, 256);
    x.fillStyle = color;
    x.beginPath(); x.moveTo(0, 256);
    for (var px = 0; px <= 1024; px += 12) {
      var yy = base
        + Math.sin(px * 0.011) * amp
        + Math.sin(px * 0.029 + 1.3) * amp * 0.45
        + Math.sin(px * 0.006 + 2.1) * amp * 0.7;
      x.lineTo(px, yy);
    }
    x.lineTo(1024, 256); x.closePath(); x.fill();
    var t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }

  function rebuildBackground(TH) {
    if (B.skyTex) B.skyTex.dispose();
    if (B.farTex) B.farTex.dispose();
    if (B.nearTex) B.nearTex.dispose();
    B.skyTex = makeSkyTexture(TH);
    B.farTex = makeHillsTexture(TH, TH.hillFar || '#16361e', 150, 42);
    B.nearTex = makeHillsTexture(TH, TH.hillNear || '#1f4a28', 198, 30);
    B.bg.sky.material.map = B.skyTex; B.bg.sky.material.needsUpdate = true;
    B.bg.far.material.map = B.farTex; B.bg.far.material.needsUpdate = true;
    B.bg.near.material.map = B.nearTex; B.bg.near.material.needsUpdate = true;
    B.scene.background = new THREE.Color(TH.sky1 || '#07100a');
  }

  /* ---------- 初始化 ---------- */
  function init() {
    if (B.ready) return;
    VW = g('VW') || 960; VH = g('VH') || 540;
    TILE = g('TILE') || 20; COLS = g('COLS') || 230; ROWS = g('ROWS') || 27;

    var canvas = document.getElementById('gl');
    if (!canvas) return;

    B.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
    B.renderer.setPixelRatio(Math.min(2, global.devicePixelRatio || 1));
    B.renderer.setSize(VW, VH, false);
    B.renderer.setClearColor(0x07100a, 1);

    B.scene = new THREE.Scene();
    B.camera = new THREE.OrthographicCamera(0, VW, 0, -VH, 0.1, 5000);
    B.camera.position.set(0, 0, 1800);

    // 光照：环境光 + 主平行光（左上前方）+ 补光
    B.scene.add(new THREE.AmbientLight(0xffffff, 0.62));
    var key = new THREE.DirectionalLight(0xfff0d0, 0.85);
    key.position.set(-400, 600, 900); B.scene.add(key);
    var fill = new THREE.DirectionalLight(0x8fc0ff, 0.32);
    fill.position.set(500, -200, 500); B.scene.add(fill);

    // 背景三层
    var bgMatSky = new THREE.MeshBasicMaterial({ map: null, depthWrite: false });
    var bgMatFar = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthWrite: false });
    var bgMatNear = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthWrite: false });
    B.bg.sky = new THREE.Mesh(new THREE.PlaneGeometry(VW * 1.15, VH * 1.15), bgMatSky);
    B.bg.far = new THREE.Mesh(new THREE.PlaneGeometry(VW * 1.5, VH * 0.62), bgMatFar);
    B.bg.near = new THREE.Mesh(new THREE.PlaneGeometry(VW * 1.5, VH * 0.55), bgMatNear);
    B.bg.sky.position.z = -600; B.bg.far.position.z = -420; B.bg.near.position.z = -260;
    B.bg.far.position.y = -VH * 0.70; B.bg.near.position.y = -VH * 0.78;
    B.scene.add(B.bg.sky, B.bg.far, B.bg.near);

    // 地形实例网格
    var cube = new THREE.BoxGeometry(1, 1, 1);
    var cap = COLS * ROWS;
    B.mats.dirt = lambert('#33491f');
    B.mats.grass = lambert('#5a8c30');
    B.mats.steel = lambert('#5a6068');
    B.mats.crate = lambert('#8a5a26');
    B.terrain.dirt = new THREE.InstancedMesh(cube, B.mats.dirt, cap);
    B.terrain.grass = new THREE.InstancedMesh(cube, B.mats.grass, cap);
    B.terrain.steel = new THREE.InstancedMesh(cube, B.mats.steel, cap);
    B.terrain.crate = new THREE.InstancedMesh(cube, B.mats.crate, cap);
    Object.keys(B.terrain).forEach(function (k) {
      var m = B.terrain[k];
      m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      B.scene.add(m);
    });

    // 粒子实例网格
    B.particles = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      B.particleCap
    );
    B.particles.count = 0; B.particles.frustumCulled = false;
    B.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    B.scene.add(B.particles);

    // 通用道具池
    ['goalFlag', 'redFlag', 'door', 'ladder', 'deathBox', 'corpse'].forEach(function (k) { B.props[k] = []; });

    B.ready = true;
    applyTheme(g('TH') || {});
  }

  function applyTheme(TH) {
    B.mats.dirt.color.set(TH.dirt || '#33491f');
    B.mats.grass.color.set(TH.grass || '#5a8c30');
    B.mats.steel.color.set(TH.steel || '#5a6068');
    B.mats.crate.color.set(TH.crate || '#8a5a26');
    rebuildBackground(TH);
  }

  /* ---------- 士兵 ---------- */
  function makeSoldier() {
    var group = new THREE.Group();
    var bodyMat = lambert('#7fb03a');
    var helmMat = lambert('#2f5a1c');
    var darkMat = lambert('#223015');
    var skinMat = lambert('#c9a882');
    var gunMat = lambert('#2a2a24');
    var bootMat = lambert('#0a1208');

    function box(w, h, d, mat, x, y, z, parent) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      (parent || group).add(m);
      return m;
    }

    var legL = box(5, 12, 8, darkMat, -4, 6, 0);
    var legR = box(5, 12, 8, darkMat, 4, 6, 0);
    box(7, 3, 9, bootMat, -4, 1.5, 1);
    box(7, 3, 9, bootMat, 4, 1.5, 1);
    var torso = box(15, 16, 12, bodyMat, 0, 20, 0);
    box(15, 3, 12, helmMat, 0, 27, 0);
    box(5, 12, 8, darkMat, -9, 21, -1);
    box(11, 8, 10, skinMat, 0, 34, 0);
    var helmet = box(13, 5, 12, helmMat, 0, 39, 0);
    box(3, 2, 1, new THREE.MeshBasicMaterial({ color: 0x0e1a0c }), 3, 34, 6);

    var gunPivot = new THREE.Group();
    gunPivot.position.set(0, 28, 8);
    group.add(gunPivot);
    var gunMesh = new THREE.Mesh(new THREE.BoxGeometry(18, 4, 5), gunMat);
    gunMesh.position.set(9, 0, 0);
    gunPivot.add(gunMesh);
    box(4, 3, 4, new THREE.MeshBasicMaterial({ color: 0x1a1a16 }), 19, -1, 0, gunPivot);

    group.userData = {
      bodyMat: bodyMat, helmMat: helmMat, legL: legL, legR: legR,
      torso: torso, helmet: helmet, gunPivot: gunPivot, gunMesh: gunMesh
    };
    group.visible = false;
    return group;
  }

  function updateSoldiers(cam, TH) {
    var list = g('enemies') || [];
    var p = g('player');
    var n = 0;

    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.x - cam.x < -90 || e.x - cam.x > VW + 90) continue;
      var s = getPool(B.soldiers, n, makeSoldier);
      var u = s.userData;
      n++;
      s.visible = true;
      var deadT = e.dead ? Math.min(1, (e.deadT || 0) / 900) : 0;
      s.position.set(e.x + e.w / 2, -(e.y + e.h) + deadT * 16, 18 + deadT * 6);
      s.rotation.z = deadT * 1.5;
      u.bodyMat.color.set(e.hurtT > 0 ? '#d8a0a0' : (e.t && e.t.col) || '#8a8a70');
      u.helmMat.color.set((e.t && e.t.helm) || '#444');
      var aimA = p ? Math.atan2((p.y + p.h / 2) - (e.y + 15), (p.x + p.w / 2) - (e.x + e.w / 2)) : 0;
      u.gunPivot.rotation.z = -aimA;
      var sw = e.walk ? Math.sin(e.walk) * 0.5 : 0;
      u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
      u.gunMesh.scale.x = 1;
      s.scale.setScalar(1);
    }

    if (p && !p.dead) {
      var ps = getPool(B.soldiers, n, makeSoldier);
      var pu = ps.userData;
      n++;
      ps.visible = true;
      ps.position.set(p.x + p.w / 2, -(p.y + p.h), 24);
      ps.rotation.z = 0;
      pu.bodyMat.color.set(TH.green || '#7fb03a');
      pu.helmMat.color.set(TH.greenD || '#2f5a1c');
      var mx = (g('mouse') ? g('mouse').x : VW / 2) + cam.x;
      var my = (g('mouse') ? g('mouse').y : VH / 2) + cam.y;
      var pang = Math.atan2(my - (p.y + (p.crouch ? 12 : 14)), mx - (p.x + p.w / 2));
      pu.gunPivot.rotation.z = -pang;
      var gunLen = (g('GUN_LEN') && g('GUN_LEN')[p.wp]) || 16;
      pu.gunMesh.scale.x = Math.max(0.35, gunLen / 18);
      ps.scale.y = p.crouch ? 0.66 : 1;
      var psw = p.walk ? Math.sin(p.walk) * 0.5 : 0;
      pu.legL.rotation.x = psw; pu.legR.rotation.x = -psw;
    }

    for (var k = n; k < B.soldiers.length; k++) B.soldiers[k].visible = false;
  }

  /* ---------- 子弹 ---------- */
  function makeBullet() {
    var m = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xe8d98a })
    );
    m.visible = false;
    return m;
  }

  function updateBullets(cam) {
    var n = 0;
    var own = g('bullets') || [], enemy = g('ebullets') || [];
    function put(b, color) {
      var m = getPool(B.bullets, n, makeBullet);
      n++; m.visible = true;
      m.position.set(b.x, -b.y, 44);
      m.material.color.set(color);
      var sp = Math.sqrt((b.vx || 0) * (b.vx || 0) + (b.vy || 0) * (b.vy || 0));
      var sc = 0.85 + Math.min(0.6, sp / 30);
      m.scale.set(1.7 * sc, 0.85, 0.85);
      m.rotation.z = -Math.atan2(b.vy || 0, b.vx || 1);
    }
    for (var i = 0; i < own.length; i++) put(own[i], '#ffe08a');
    for (var j = 0; j < enemy.length; j++) put(enemy[j], '#ff8a5a');
    for (var k = n; k < B.bullets.length; k++) B.bullets[k].visible = false;
  }

  /* ---------- 手雷 ---------- */
  function makeGren() {
    var grp = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(9, 9, 9), lambert('#3d4a26'));
    grp.add(body);
    var pin = new THREE.Mesh(new THREE.BoxGeometry(3, 5, 3), lambert('#6a7a3a'));
    pin.position.y = 6; grp.add(pin);
    grp.visible = false;
    return grp;
  }

  /* ---------- 掉落物 ---------- */
  function makeDrop() {
    var m = new THREE.Mesh(new THREE.OctahedronGeometry(7, 0), lambert('#ffcf3a'));
    m.visible = false;
    return m;
  }

  function dropColor(d) {
    var type = d.type;
    if (type === 'coin') return '#ffcf3a';
    if (type === 'card' || type === 'sell' || type === 'book') {
      return g('cardCol') ? g('cardCol')(d.lv || d.tier || 1) : '#a06ad0';
    }
    if (type === 'item') return g('itemCol') ? g('itemCol')(d.tier) : '#7fd8a0';
    if (type === 'gren') return '#6a7a3a';
    return '#c9d6b0';
  }

  function updateDrops(cam) {
    var list = g('drops') || [];
    var n = 0, t = (g('elapsed') || 0) / 400;
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d.x - cam.x < -60 || d.x - cam.x > VW + 60) continue;
      var m = getPool(B.drops, n, makeDrop);
      n++; m.visible = true;
      m.position.set(d.x + 7, -(d.y + 7 + Math.sin(t + i) * 2), 30);
      m.material.color.set(dropColor(d));
      m.rotation.y = t * 1.4 + i;
      var pulse = d.gold ? 1.25 + Math.sin(t * 2) * 0.18 : 1;
      m.scale.setScalar(pulse);
    }
    for (var k = n; k < B.drops.length; k++) B.drops[k].visible = false;
  }

  /* ---------- 粒子 ---------- */
  function updateParticles(cam) {
    var list = g('parts') || [];
    var n = 0;
    for (var i = 0; i < list.length && n < B.particleCap; i++) {
      var p = list[i];
      var a = Math.max(0, Math.min(1, (p.life || 0) / (p.max || 1)));
      var s = Math.max(0.5, (p.s || 3) * (0.4 + a * 0.6));
      B.dummy.position.set(p.x, -p.y, 48);
      B.dummy.rotation.set(0, 0, 0);
      B.dummy.scale.set(s, s, s);
      B.dummy.updateMatrix();
      B.particles.setMatrixAt(n, B.dummy.matrix);
      B.col.set(p.col || '#ffffff');
      B.particles.setColorAt(n, B.col);
      n++;
    }
    B.particles.count = n;
    B.particles.instanceMatrix.needsUpdate = true;
    if (B.particles.instanceColor) B.particles.instanceColor.needsUpdate = true;
  }

  /* ---------- 道具（旗 / 门 / 梯 / 死亡盒 / 尸体） ---------- */
  function flagProp() {
    var grp = new THREE.Group();
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 50, 8), lambert('#9aa0a6'));
    pole.position.y = 25; grp.add(pole);
    var cloth = new THREE.Mesh(new THREE.BoxGeometry(24, 18, 2), lambert('#d83a2e'));
    cloth.position.set(13, 41, 0); grp.add(cloth);
    var base = new THREE.Mesh(new THREE.BoxGeometry(28, 5, 12), lambert('#7a1a14'));
    base.position.y = 2; grp.add(base);
    grp.userData.cloth = cloth;
    grp.visible = false;
    return grp;
  }

  function doorProp() {
    var grp = new THREE.Group();
    var frame = new THREE.Mesh(new THREE.BoxGeometry(34, 58, 14), lambert('#2a2418'));
    frame.position.y = 29; grp.add(frame);
    var panel = new THREE.Mesh(new THREE.BoxGeometry(26, 52, 16), lambert('#a06ad0'));
    panel.position.set(0, 29, 2); grp.add(panel);
    grp.userData.panel = panel;
    grp.visible = false;
    return grp;
  }

  function ladderProp() {
    var grp = new THREE.Group();
    var railMat = lambert('#6a5a30');
    var r1 = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 3), railMat);
    var r2 = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 3), railMat);
    grp.add(r1, r2);
    grp.userData.rails = [r1, r2];
    grp.visible = false;
    return grp;
  }

  function boxProp() {
    var grp = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 20), lambert('#8a5a2e'));
    grp.add(body);
    grp.userData.body = body;
    grp.visible = false;
    return grp;
  }

  function corpseProp() {
    var m = new THREE.Mesh(new THREE.BoxGeometry(18, 10, 8), lambert('#3a3a30'));
    m.visible = false;
    return m;
  }

  function updateProps(cam, TH) {
    var idx = { goalFlag: 0, redFlag: 0, door: 0, ladder: 0, deathBox: 0, corpse: 0 };
    function take(kind, factory) {
      var arr = B.props[kind];
      var p = getPool(arr, idx[kind]++, factory);
      p.visible = true;
      return p;
    }
    var t = (g('elapsed') || 0) / 200;

    // 目标旗
    var flag = g('flag');
    if (flag && flag.x - cam.x > -200 && flag.x - cam.x < VW + 200) {
      var fg = take('goalFlag', flagProp);
      fg.position.set(flag.x, -flag.y, 16);
      fg.userData.cloth.scale.x = 1 + Math.sin(t) * 0.06;
      fg.userData.cloth.material.color.set(TH.greenD || '#2f5a1c');
    }

    // 红旗（战役多据点 / 跑酷单点 / 撤离点）
    var rf = g('redFlags') || [];
    for (var i = 0; i < rf.length; i++) {
      var r = rf[i];
      if (r.x - cam.x < -80 || r.x - cam.x > VW + 80) continue;
      var rp = take('redFlag', flagProp);
      rp.position.set(r.x, -r.y, 16);
      rp.userData.cloth.material.color.set(r.captured ? (TH.accent || '#46c8d8') : '#d83a2e');
      rp.userData.cloth.scale.x = 1 + Math.sin(t + i) * 0.08;
    }
    var rf1 = g('redFlag');
    if (rf1 && rf1.x - cam.x > -80 && rf1.x - cam.x < VW + 80) {
      var rp1 = take('redFlag', flagProp);
      rp1.position.set(rf1.x, -rf1.y, 16);
      rp1.userData.cloth.material.color.set('#d83a2e');
    }
    var exf = g('extractFlag');
    if (exf && exf.x - cam.x > -80 && exf.x - cam.x < VW + 80) {
      var rpe = take('redFlag', flagProp);
      rpe.position.set(exf.x, -exf.y, 16);
      rpe.userData.cloth.material.color.set('#d83a2e');
    }

    // 房卡门
    var houses = g('keyHouses') || [];
    for (var j = 0; j < houses.length; j++) {
      var h = houses[j];
      if (h.opened || h.x - cam.x < -90 || h.x - cam.x > VW + 90) continue;
      var dp = take('door', doorProp);
      dp.position.set(h.x, -h.y, 10);
      dp.userData.panel.material.color.set(g('cardCol') ? g('cardCol')(h.lv) : '#a06ad0');
    }

    // 梯子
    var ladders = g('ladders') || [];
    for (var k = 0; k < ladders.length; k++) {
      var L = ladders[k];
      var lx = L.c * TILE - cam.x;
      if (lx < -40 || lx > VW + 40) continue;
      var lp = take('ladder', ladderProp);
      var hgt = (L.bot - L.top + 1) * TILE;
      var rails = lp.userData.rails;
      rails[0].scale.set(1, hgt, 1); rails[0].position.set(-5, -(L.top * TILE + hgt / 2), 12);
      rails[1].scale.set(1, hgt, 1); rails[1].position.set(5, -(L.top * TILE + hgt / 2), 12);
    }

    // 死亡木盒
    var boxes = g('deathBoxes') || [];
    for (var m = 0; m < boxes.length; m++) {
      var db = boxes[m];
      if (db.taken || db.x - cam.x < -60 || db.x - cam.x > VW + 60) continue;
      var bp = take('deathBox', boxProp);
      bp.position.set(db.x + db.w / 2, -(db.y + db.h / 2), 14);
      bp.userData.body.scale.set(db.w - 4, db.h - 4, 1);
    }

    // 尸体
    var corpses = g('corpses') || [];
    for (var c = 0; c < corpses.length; c++) {
      var cp = corpses[c];
      if (cp.x - cam.x < -60 || cp.x - cam.x > VW + 60) continue;
      var corpse = take('corpse', corpseProp);
      corpse.position.set(cp.x + 9, -(cp.y + 20), 14);
      corpse.material.opacity = Math.max(0, 1 - cp.t / 900);
      corpse.material.transparent = true;
    }

    Object.keys(B.props).forEach(function (kind) {
      var arr = B.props[kind];
      for (var q = idx[kind]; q < arr.length; q++) arr[q].visible = false;
    });
  }

  /* ---------- 地形 ---------- */
  function updateTerrain(cam, TH) {
    var tiles = g('tiles');
    if (!tiles) return;
    var c0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
    var c1 = Math.min(COLS - 1, Math.ceil((cam.x + VW) / TILE) + 1);
    var themeChanged = B.lastTH !== TH;
    if (!themeChanged && c0 === B.lastC0 && c1 === B.lastC1 && tiles === B.lastTiles) return;

    if (themeChanged) applyTheme(TH);
    B.lastC0 = c0; B.lastC1 = c1; B.lastTiles = tiles; B.lastTH = TH;

    var nd = 0, ng = 0, ns = 0, nc = 0;
    for (var c = c0; c <= c1; c++) {
      for (var r = 0; r < ROWS; r++) {
        var t = tiles[r * COLS + c];
        if (!t) continue;
        var x = c * TILE + TILE / 2;
        var y = -(r * TILE + TILE / 2);
        if (t === 1) {
          place(B.terrain.dirt, nd++, x, y, 0, TILE, TILE, 26);
          var above = r > 0 ? tiles[(r - 1) * COLS + c] : 0;
          if (!above) place(B.terrain.grass, ng++, x, -(r * TILE) - 2.5, 2, TILE, 5, 28);
        } else if (t === 2) {
          place(B.terrain.steel, ns++, x, y, 0, TILE, TILE, 22);
        } else if (t === 3) {
          place(B.terrain.crate, nc++, x, y, 2, TILE - 2, TILE - 2, 30);
        }
      }
    }
    B.terrain.dirt.count = nd;
    B.terrain.grass.count = ng;
    B.terrain.steel.count = ns;
    B.terrain.crate.count = nc;
    ['dirt', 'grass', 'steel', 'crate'].forEach(function (k) {
      B.terrain[k].instanceMatrix.needsUpdate = true;
    });
  }

  /* ---------- 主渲染入口 ---------- */
  function render() {
    if (!B.ready || !B.enabled) return;
    var cam = g('cam');
    var TH = g('TH') || {};
    if (!cam) return;

    B.camera.position.x = cam.x;
    B.camera.position.y = -cam.y;

    // 背景视差
    B.bg.sky.position.x = cam.x + VW / 2;
    B.bg.sky.position.y = -VH / 2;
    B.bg.far.position.x = cam.x * 0.72 + VW / 2;
    B.bg.near.position.x = cam.x * 0.45 + VW / 2;

    updateTerrain(cam, TH);
    updateProps(cam, TH);
    updateSoldiers(cam, TH);
    updateDrops(cam);
    updateBullets(cam);
    updateParticles(cam);

    B.renderer.render(B.scene, B.camera);
  }

  function toggle() {
    B.enabled = !B.enabled;
    return B.enabled;
  }

  global.Battle3D = {
    ready: false,
    enabled: true,
    init: init,
    render: render,
    toggle: toggle,
    get isReady() { return B.ready; },
    get isEnabled() { return B.enabled; }
  };
  Object.defineProperty(global.Battle3D, 'ready', { get: function () { return B.ready; } });
  Object.defineProperty(global.Battle3D, 'enabled', {
    get: function () { return B.enabled; },
    set: function (v) { B.enabled = !!v; }
  });
})(window);
