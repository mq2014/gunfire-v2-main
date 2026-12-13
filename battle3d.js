/* ============================================================
 * battle3d.js — 枪林弹雨 V2 · Three.js 写实风 3D 战斗渲染层
 *
 * 设计原则：
 *   1. 只读游戏全局状态（player / enemies / tiles / bullets ...），不修改任何逻辑
 *   2. 双 canvas 叠加：3D 层绘制战场，原 2D 层绘制 HUD / 菜单 / 按钮命中
 *   3. 屏幕坐标映射与原 2D 一致：screenX = worldX - cam.x，screenY = worldY - cam.y
 *      （Three.js 中 y 轴向上，因此 threeY = -(worldY)）
 *   4. 全部实体对象池化，地形用 InstancedMesh，避免每帧 GC
 *   5. 写实风：PBR 材质 + 程序化贴图 + 平行光软阴影 + 港口水面场景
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
    mats: {}, tex: {},
    terrain: {},
    bg: {},
    soldiers: [], bullets: [], drops: [],
    particles: null, particleCap: 600,
    props: {}, decos: [],
    lastC0: -999, lastC1: -999, lastTiles: null, lastTH: null,
    dummy: new THREE.Object3D(),
    col: new THREE.Color(),
    keyLight: null, shadowGround: null,
    waterMats: [],
    time: 0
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

  /* ---------- 程序化贴图（写实噪点 / 混凝土 / 金属 / 木箱 / 水面） ---------- */
  function noiseTex(base, kind, seed) {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var x = c.getContext('2d');
    x.fillStyle = base; x.fillRect(0, 0, 128, 128);
    var rnd = (function (s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })(seed || 7);
    var i, j;
    // 细颗粒噪点
    for (i = 0; i < 2600; i++) {
      var a = rnd() * 0.13;
      x.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,' + a.toFixed(3) + ')' : 'rgba(0,0,0,' + a.toFixed(3) + ')';
      x.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    if (kind === 'dirt') {
      for (i = 0; i < 60; i++) {
        x.fillStyle = 'rgba(20,40,12,' + (0.05 + rnd() * 0.18).toFixed(3) + ')';
        x.beginPath(); x.ellipse(rnd() * 128, rnd() * 128, 2 + rnd() * 7, 1 + rnd() * 3, rnd() * 3, 0, 7); x.fill();
      }
    } else if (kind === 'grass') {
      for (i = 0; i < 160; i++) {
        x.strokeStyle = 'rgba(190,230,120,' + (0.10 + rnd() * 0.25).toFixed(3) + ')';
        x.lineWidth = 1;
        var gx = rnd() * 128, gy = rnd() * 22;
        x.beginPath(); x.moveTo(gx, gy + 6); x.lineTo(gx + (rnd() - 0.5) * 4, gy); x.stroke();
      }
    } else if (kind === 'steel') {
      for (i = 0; i < 7; i++) {
        x.fillStyle = 'rgba(0,0,0,' + (0.05 + rnd() * 0.12).toFixed(3) + ')';
        x.fillRect(0, i * 18 + 4, 128, 1);
      }
      for (i = 0; i < 10; i++) {
        x.fillStyle = 'rgba(255,255,255,0.09)';
        x.beginPath(); x.arc(6 + rnd() * 116, 6 + rnd() * 116, 1.6, 0, 7); x.fill();
      }
      for (i = 0; i < 14; i++) { // 锈斑
        x.fillStyle = 'rgba(150,74,32,' + (0.06 + rnd() * 0.14).toFixed(3) + ')';
        x.beginPath(); x.ellipse(rnd() * 128, rnd() * 128, 3 + rnd() * 9, 2 + rnd() * 6, rnd() * 3, 0, 7); x.fill();
      }
    } else if (kind === 'crate') {
      for (i = 0; i < 22; i++) {
        x.strokeStyle = 'rgba(40,20,5,' + (0.08 + rnd() * 0.18).toFixed(3) + ')';
        x.lineWidth = 1 + rnd() * 2;
        x.beginPath(); x.moveTo(0, i * 6 + rnd() * 3); x.bezierCurveTo(40, i * 6 + rnd() * 5, 90, i * 6 - rnd() * 4, 128, i * 6 + rnd() * 3); x.stroke();
      }
      x.strokeStyle = 'rgba(30,16,4,0.35)'; x.lineWidth = 4;
      x.strokeRect(4, 4, 120, 120);
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  function skyTexture(TH) {
    var c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    var x = c.getContext('2d');
    var grd = x.createLinearGradient(0, 0, 0, 512);
    grd.addColorStop(0, TH.sky1 || '#7ba0b8');
    grd.addColorStop(0.55, TH.sky2 || '#a8c4cc');
    grd.addColorStop(1, TH.hillFar || '#6d8a7e');
    x.fillStyle = grd; x.fillRect(0, 0, 1024, 512);
    // 云层
    for (var i = 0; i < 26; i++) {
      var cx = (i * 137 + 40) % 1024, cy = 40 + (i * 53) % 210;
      var r = 26 + (i * 17) % 54;
      var cg = x.createRadialGradient(cx, cy, 2, cx, cy, r);
      cg.addColorStop(0, 'rgba(255,255,255,' + (TH.cloud ? 0.34 : 0.28) + ')');
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    }
    var t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }

  function harborTexture(TH) {
    // 远景港口剪影（透明背景，只画集装箱 / 吊机 / 防波堤）
    var c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    var x = c.getContext('2d');
    x.clearRect(0, 0, 1024, 256);
    var rnd = (function () { var s = 31; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    for (var b = 0; b < 30; b++) {
      var bx = b * 36 + rnd() * 12, bw = 20 + rnd() * 34, bh = 12 + rnd() * 56;
      x.fillStyle = 'rgba(38,58,62,' + (0.22 + rnd() * 0.22).toFixed(3) + ')';
      x.fillRect(bx, 200 - bh, bw, bh);
      if (b % 5 === 0) {
        x.strokeStyle = 'rgba(40,60,64,0.30)'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(bx + bw / 2, 200 - bh); x.lineTo(bx + bw / 2, 200 - bh - 46); x.lineTo(bx + bw / 2 + 38, 200 - bh - 38); x.stroke();
      }
    }
    x.fillStyle = 'rgba(46,64,66,0.42)'; x.fillRect(0, 198, 1024, 10);
    var t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }

  function waterTexture(TH) {
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var x = c.getContext('2d');
    var base = new THREE.Color(TH.hillFar || '#3c5e64');
    base.multiplyScalar(0.62); // 加深水面，贴近真实海色
    x.fillStyle = '#' + base.getHexString(); x.fillRect(0, 0, 256, 256);
    var rnd = (function () { var s = 91; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    for (var i = 0; i < 190; i++) {
      var yy = rnd() * 256;
      x.strokeStyle = 'rgba(190,222,216,' + (0.05 + rnd() * 0.16).toFixed(3) + ')';
      x.lineWidth = 1 + rnd();
      x.beginPath(); x.moveTo(rnd() * 256, yy);
      x.quadraticCurveTo(rnd() * 256, yy - 3, rnd() * 256, yy); x.stroke();
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1);
    t.needsUpdate = true; return t;
  }

  var DEFAULT_COL = { dirt: '#33491f', grass: '#5a8c30', steel: '#5a6068', crate: '#8a5a26' };

  function rebuildTextures(TH) {
    ['dirt', 'grass', 'steel', 'crate'].forEach(function (k) {
      if (B.tex[k]) B.tex[k].dispose();
      B.tex[k] = noiseTex(TH[k] || DEFAULT_COL[k], k, 7 + k.length);
      B.mats[k].map = B.tex[k];
      B.mats[k].color.set('#ffffff');
      B.mats[k].needsUpdate = true;
    });
    if (B.tex.grassTop) B.tex.grassTop.dispose();
    B.tex.grassTop = noiseTex(TH.grass || '#5a8c30', 'grass', 19);
    B.mats.grassTop.map = B.tex.grassTop;
    B.mats.grassTop.color.set('#ffffff');
    B.mats.grassTop.needsUpdate = true;

    if (B.bg.sky) {
      if (B.bg.sky.material.map) B.bg.sky.material.map.dispose();
      B.bg.sky.material.map = skyTexture(TH); B.bg.sky.material.needsUpdate = true;
    }
    if (B.bg.harbor) {
      if (B.bg.harbor.material.map) B.bg.harbor.material.map.dispose();
      B.bg.harbor.material.map = harborTexture(TH); B.bg.harbor.material.needsUpdate = true;
    }
    if (B.bg.water) {
      if (B.bg.water.material.map) B.bg.water.material.map.dispose();
      var wt = waterTexture(TH); B.bg.water.material.map = wt; B.bg.water.material.needsUpdate = true;
    }
    if (B.scene) B.scene.background = new THREE.Color(TH.sky1 || '#7ba0b8');
    if (B.scene) B.scene.fog = new THREE.Fog(new THREE.Color(TH.sky2 || '#a8c4cc'), 1950, 3400);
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
    B.renderer.setClearColor(0x7ba0b8, 1);
    B.renderer.shadowMap.enabled = true;
    B.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputEncoding' in B.renderer) B.renderer.outputEncoding = THREE.sRGBEncoding;
    if ('toneMapping' in B.renderer) { B.renderer.toneMapping = THREE.ACESFilmicToneMapping; B.renderer.toneMappingExposure = 1.15; }

    B.scene = new THREE.Scene();
    B.camera = new THREE.OrthographicCamera(0, VW, 0, -VH, 0.1, 5000);
    B.camera.position.set(0, 0, 1800);

    // 光照：半球环境光 + 主平行光（带软阴影）+ 冷色补光
    B.scene.add(new THREE.HemisphereLight(0xdcecf5, 0x4a4a30, 0.92));
    var key = new THREE.DirectionalLight(0xfff2d8, 1.12);
    key.position.set(-300, 520, 700);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -620; key.shadow.camera.right = 620;
    key.shadow.camera.top = 380; key.shadow.camera.bottom = -380;
    key.shadow.camera.near = 100; key.shadow.camera.far = 2200;
    key.shadow.bias = -0.0022;
    key.shadow.normalBias = 1.5;
    B.scene.add(key); B.scene.add(key.target);
    B.keyLight = key;
    var fill = new THREE.DirectionalLight(0xa9c6e0, 0.34);
    fill.position.set(420, -180, 560); B.scene.add(fill);

    // 背景：天空 / 港口剪影 / 水面
    var matSky = new THREE.MeshBasicMaterial({ map: null, depthWrite: false, fog: false });
    var matHarbor = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthWrite: false, opacity: 0.95, fog: false });
    var matWater = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthWrite: false, opacity: 0.95, fog: false });
    B.bg.sky = new THREE.Mesh(new THREE.PlaneGeometry(VW * 1.2, VH * 1.2), matSky);
    B.bg.harbor = new THREE.Mesh(new THREE.PlaneGeometry(VW * 1.5, VH * 0.34), matHarbor);
    B.bg.water = new THREE.Mesh(new THREE.PlaneGeometry(VW * 1.5, VH * 0.26), matWater);
    B.bg.sky.position.set(0, 0, -900);
    B.bg.harbor.position.set(0, -VH * 0.30, -720);
    B.bg.water.position.set(0, -VH * 0.62, -640);
    B.scene.add(B.bg.sky, B.bg.harbor, B.bg.water);

    // 材质：写实 PBR
    B.mats.dirt = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0.0 });
    B.mats.grass = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, metalness: 0.0 });
    B.mats.grassTop = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0 });
    B.mats.steel = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.58 });
    B.mats.crate = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0 });

    // 地形实例网格
    var cube = new THREE.BoxGeometry(1, 1, 1);
    var cap = COLS * ROWS;
    B.terrain.dirt = new THREE.InstancedMesh(cube, B.mats.dirt, cap);
    B.terrain.grass = new THREE.InstancedMesh(cube, B.mats.grassTop, cap);
    B.terrain.steel = new THREE.InstancedMesh(cube, B.mats.steel, cap);
    B.terrain.crate = new THREE.InstancedMesh(cube, B.mats.crate, cap);
    Object.keys(B.terrain).forEach(function (k) {
      var m = B.terrain[k];
      m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true; m.receiveShadow = true;
      B.scene.add(m);
    });

    // 粒子实例网格
    B.particles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.5, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      B.particleCap
    );
    B.particles.count = 0; B.particles.frustumCulled = false;
    B.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    B.scene.add(B.particles);

    // 通用道具池
    ['goalFlag', 'redFlag', 'door', 'ladder', 'deathBox', 'corpse', 'rock', 'fish', 'supply', 'shell'].forEach(function (k) { B.props[k] = []; });

    B.ready = true;
    applyTheme(g('TH') || {});
  }

  function applyTheme(TH) {
    B.mats.dirt.color.set('#ffffff');
    B.mats.grass.color.set('#ffffff');
    B.mats.steel.color.set('#ffffff');
    B.mats.crate.color.set('#ffffff');
    rebuildTextures(TH);
  }

  /* ---------- 写实士兵 ---------- */
  function mat(color, rough, metal) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.86 : rough, metalness: metal || 0 });
  }
  function box(w, h, d, m, x, y, z, parent) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    (parent || B.scene).add(mesh);
    return mesh;
  }

  function makeSoldier() {
    var grp = new THREE.Group();
    var cloth = mat('#6f7a4a', 0.94);       // 战术服主色（按实体主题覆盖）
    var vest = mat('#3c4530', 0.92);        // 战术背心
    var helm = mat('#414a38', 0.82, 0.12);  // 头盔
    var skin = mat('#c9a882', 0.92);
    var dark = mat('#20261e', 0.95);
    var metal = mat('#23272b', 0.5, 0.7);
    var boot = mat('#181a17', 0.96);

    // 腿（可摆动）
    var legL = new THREE.Group(), legR = new THREE.Group();
    legL.position.set(-3.6, 13, 0); legR.position.set(3.6, 13, 0);
    grp.add(legL, legR);
    box(4.6, 8, 5.4, cloth, 0, -4, 0, legL);
    box(4.6, 8, 5.4, cloth, 0, -4, 0, legR);
    box(5.6, 3.2, 7.4, boot, 0, -9.2, 0.8, legL);
    box(5.6, 3.2, 7.4, boot, 0, -9.2, 0.8, legR);
    // 护膝
    box(5, 3, 2, dark, 0, -5.5, 3.1, legL);
    box(5, 3, 2, dark, 0, -5.5, 3.1, legR);

    // 躯干 + 战术背心
    var torso = box(13, 14, 9, cloth, 0, 19, 0, grp);
    var vestM = box(14, 11, 10.4, vest, 0, 19.5, 0.6, grp);
    // 弹匣袋
    for (var i = -1; i <= 1; i++) box(3.6, 4.4, 2.2, dark, i * 4.2, 17.5, 6.3, grp);
    // 背包
    box(10, 12, 5.6, dark, 0, 20, -7.2, grp);
    box(10.8, 2.2, 6, cloth, 0, 25, -7.4, grp);
    // 肩带
    box(2, 12, 1.4, dark, -5.2, 20, 5.6, grp);
    box(2, 12, 1.4, dark, 5.2, 20, 5.6, grp);
    // 腰带
    box(14.4, 2.4, 10, dark, 0, 12.4, 0, grp);

    // 手臂（左臂持枪）
    var armL = new THREE.Group(); armL.position.set(-6.8, 25, 1); grp.add(armL);
    box(3.8, 8, 4.4, cloth, 0, -3.8, 0, armL);
    box(4.4, 3, 4.8, dark, 0, -8, 1.2, armL); // 手套
    var armR = new THREE.Group(); armR.position.set(6.8, 25, 1); grp.add(armR);
    box(3.8, 8, 4.4, cloth, 0, -3.8, 0, armR);
    box(4.4, 3, 4.8, dark, 0, -8, 1.2, armR);

    // 头 + 头盔 + 护目镜
    var head = box(9, 9, 8.6, skin, 0, 33, 0.4, grp);
    var helmet = new THREE.Mesh(new THREE.SphereGeometry(5.8, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), helm);
    helmet.position.set(0, 36.5, 0.3); helmet.castShadow = true; grp.add(helmet);
    box(11.4, 1.4, 9.2, dark, 0, 34.6, 1.2, grp);       // 头盔檐
    box(9.4, 2.6, 1.2, mat('#1e2a2c', 0.28, 0.35), 0, 33.4, 5.1, grp); // 护目镜
    box(2.2, 3.4, 2.2, dark, 6.2, 36.4, 0, grp);        // 耳机

    // 武器（可旋转）
    var gunPivot = new THREE.Group();
    gunPivot.position.set(0, 27.5, 7.6);
    grp.add(gunPivot);
    var gunMesh = box(17, 3.4, 3.2, metal, 8, 0, 0, gunPivot);
    box(6, 1.5, 1.5, metal, 18.5, 0.3, 0, gunPivot);     // 枪管
    box(3, 4.4, 2.4, metal, 7, -3.2, 0, gunPivot);       // 弹匣
    box(2.6, 3.6, 2.2, dark, 2, -3, 0, gunPivot);        // 握把
    box(4, 1.6, 1.6, metal, 8, 2.6, 0, gunPivot);        // 瞄具

    grp.userData = {
      cloth: cloth, vest: vest, helm: helm, skin: skin,
      legL: legL, legR: legR, torso: torso, helmet: helmet,
      gunPivot: gunPivot, gunMesh: gunMesh, armL: armL, armR: armR
    };
    grp.visible = false;
    return grp;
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
      s.position.set(e.x + e.w / 2, -(e.y + e.h) + deadT * 18, 18 + deadT * 6);
      s.rotation.z = deadT * 1.55;
      var baseCol = (e.t && e.t.col) || '#7a8258';
      u.cloth.color.set(e.hurtT > 0 ? '#d8a0a0' : baseCol);
      u.helm.color.set((e.t && e.t.helm) || '#414a38');
      u.vest.color.set('#333b2c');
      var aimA = p ? Math.atan2((p.y + p.h / 2) - (e.y + 15), (p.x + p.w / 2) - (e.x + e.w / 2)) : 0;
      u.gunPivot.rotation.z = -aimA;
      u.armL.rotation.z = -aimA * 0.32; u.armR.rotation.z = -aimA * 0.18;
      var sw = e.walk ? Math.sin(e.walk) * 0.48 : 0;
      u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
      var gunLen = (g('GUN_LEN') && g('GUN_LEN')[e.wp]) || 16;
      u.gunMesh.scale.x = Math.max(0.4, gunLen / 17);
      s.scale.setScalar(1);
    }

    if (p && !p.dead) {
      var ps = getPool(B.soldiers, n, makeSoldier);
      var pu = ps.userData;
      n++;
      ps.visible = true;
      ps.position.set(p.x + p.w / 2, -(p.y + p.h), 24);
      ps.rotation.z = 0;
      pu.cloth.color.set('#8a8f68');
      pu.vest.color.set('#4a5038');
      pu.helm.color.set(TH.greenD || '#46503a');
      var mx = (g('mouse') ? g('mouse').x : VW / 2) + cam.x;
      var my = (g('mouse') ? g('mouse').y : VH / 2) + cam.y;
      var pang = Math.atan2(my - (p.y + (p.crouch ? 12 : 14)), mx - (p.x + p.w / 2));
      pu.gunPivot.rotation.z = -pang;
      pu.armL.rotation.z = -pang * 0.32; pu.armR.rotation.z = -pang * 0.18;
      var gunLen2 = (g('GUN_LEN') && g('GUN_LEN')[p.wp]) || 16;
      pu.gunMesh.scale.x = Math.max(0.4, gunLen2 / 17);
      ps.scale.y = p.crouch ? 0.68 : 1;
      var psw = p.walk ? Math.sin(p.walk) * 0.48 : 0;
      pu.legL.rotation.x = psw; pu.legR.rotation.x = -psw;
    }

    for (var k = n; k < B.soldiers.length; k++) B.soldiers[k].visible = false;
  }

  /* ---------- 子弹 ---------- */
  function makeBullet() {
    var m = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe08a })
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
      m.scale.set(1.65 * sc, 0.9, 0.9);
      m.rotation.z = -Math.atan2(b.vy || 0, b.vx || 1);
    }
    for (var i = 0; i < own.length; i++) put(own[i], '#ffe08a');
    for (var j = 0; j < enemy.length; j++) put(enemy[j], '#ff8a5a');
    for (var k = n; k < B.bullets.length; k++) B.bullets[k].visible = false;
  }

  /* ---------- 手雷 ---------- */
  function makeGren() {
    var grp = new THREE.Group();
    var body = new THREE.Mesh(new THREE.SphereGeometry(4.6, 8, 6), mat('#3d4a26', 0.8, 0.2));
    body.castShadow = true; grp.add(body);
    var pin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 4, 2.4), mat('#8a8a70', 0.5, 0.6));
    pin.position.y = 5.4; grp.add(pin);
    grp.visible = false;
    return grp;
  }

  /* ---------- 掉落物 ---------- */
  function makeDrop() {
    var grp = new THREE.Group();
    var gem = new THREE.Mesh(new THREE.OctahedronGeometry(7, 0), mat('#ffcf3a', 0.4, 0.35));
    gem.castShadow = true; grp.add(gem);
    var ring = new THREE.Mesh(new THREE.TorusGeometry(9, 0.7, 6, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    grp.add(ring);
    // 子弹包：黄铜弹药箱 + 三颗立起的子弹，与宝石类掉落一眼可区分
    var pack = new THREE.Group();
    var caseM = new THREE.Mesh(new THREE.BoxGeometry(13, 8, 9), mat('#8a6a2c', 0.62, 0.35));
    caseM.castShadow = true; pack.add(caseM);
    var lid = new THREE.Mesh(new THREE.BoxGeometry(13.6, 2, 9.6), mat('#c9a44a', 0.45, 0.55));
    lid.position.y = 4.8; lid.castShadow = true; pack.add(lid);
    // 箱盖白色医疗十字：提示这个补给包同时回复生命
    var crossM = mat('#f0f4ee', 0.5, 0.25);
    var crossA = new THREE.Mesh(new THREE.BoxGeometry(8, 0.6, 1.8), crossM);
    var crossB = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 8), crossM);
    crossA.position.set(-2.6, 5.9, 0); crossB.position.set(-2.6, 5.9, 0);
    pack.add(crossA, crossB);
    for (var bi = -1; bi <= 1; bi++) {
      var bullet = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 5, 8), mat('#e8c45e', 0.35, 0.7));
      bullet.position.set(bi * 3.6, 8.2, 0); bullet.castShadow = true; pack.add(bullet);
    }
    pack.visible = false; grp.add(pack);
    grp.userData.gem = gem; grp.userData.ring = ring; grp.userData.pack = pack;
    grp.visible = false;
    return grp;
  }

  function dropColor(d) {
    var type = d.type;
    if (type === 'coin') return '#ffcf3a';
    if (type === 'card' || type === 'sell' || type === 'book') {
      return g('cardCol') ? g('cardCol')(d.lv || d.tier || 1) : '#a06ad0';
    }
    if (type === 'item') return g('itemCol') ? g('itemCol')(d.tier) : '#7fd8a0';
    if (type === 'ammo') return '#e0a83c';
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
      // 子弹包用弹药箱模型，其余掉落仍用宝石 + 光环（池化复用时每帧重置可见性）
      var isAmmo = d.type === 'ammo';
      m.userData.gem.visible = !isAmmo;
      m.userData.ring.visible = !isAmmo;
      m.userData.pack.visible = isAmmo;
      if (!isAmmo) {
        m.userData.gem.material.color.set(dropColor(d));
        m.userData.ring.material.color.set(dropColor(d));
      }
      m.rotation.y = t * 1.4 + i;
      var pulse = d.gold ? 1.25 + Math.sin(t * 2) * 0.18 : (isAmmo ? 1.1 : 1);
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
      var s = Math.max(0.7, (p.s || 3) * (0.4 + a * 0.6));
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

  /* ---------- 道具 ---------- */
  function flagProp() {
    var grp = new THREE.Group();
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 52, 8), mat('#9aa0a6', 0.5, 0.65));
    pole.position.y = 26; pole.castShadow = true; grp.add(pole);
    var cloth = new THREE.Mesh(new THREE.PlaneGeometry(25, 18), new THREE.MeshStandardMaterial({ color: '#d83a2e', roughness: 0.9, side: THREE.DoubleSide }));
    cloth.position.set(13, 42, 0); cloth.castShadow = true; grp.add(cloth);
    var base = box(28, 5, 12, mat('#55504a', 0.9, 0.1), 0, 2, 0, grp);
    grp.userData.cloth = cloth;
    grp.visible = false;
    return grp;
  }

  function doorProp() {
    var grp = new THREE.Group();
    box(34, 58, 14, mat('#2a2418', 0.9), 0, 29, 0, grp);
    var panel = box(26, 52, 16, mat('#a06ad0', 0.55, 0.25), 0, 29, 2, grp);
    grp.userData.panel = panel;
    grp.visible = false;
    return grp;
  }

  function ladderProp() {
    var grp = new THREE.Group();
    var railMat = mat('#7a6a3a', 0.8, 0.35);
    var r1 = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 3), railMat);
    var r2 = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 3), railMat);
    grp.add(r1, r2);
    grp.userData.rails = [r1, r2];
    grp.visible = false;
    return grp;
  }

  function boxProp() {
    var grp = new THREE.Group();
    var body = box(1, 1, 20, mat('#6a4a2a', 0.9), 0, 0, 0, grp);
    box(20, 2, 21, mat('#3a2a18', 0.92), 0, 0, 0, grp);
    grp.userData.body = body;
    grp.visible = false;
    return grp;
  }

  function corpseProp() {
    var m = new THREE.Mesh(new THREE.BoxGeometry(20, 8, 10), mat('#3a3a30', 0.98));
    m.visible = false;
    return m;
  }

  /* ---------- 场景装饰：礁石 / 鱼群标记 / 补给包 / 弹壳 ---------- */
  function rockProp() {
    var m = new THREE.Mesh(new THREE.DodecahedronGeometry(6, 0), mat('#6b6a5e', 0.98));
    m.castShadow = true; m.receiveShadow = true;
    m.visible = false;
    return m;
  }

  function fishProp() {
    // 参考图风格：白色线框鱼形标记
    var shape = new THREE.Shape();
    shape.moveTo(-9, 0);
    shape.quadraticCurveTo(-4, 4.2, 4, 2.6);
    shape.lineTo(10, 5.4); shape.lineTo(9, 0); shape.lineTo(10, -5.4);
    shape.lineTo(4, -2.6);
    shape.quadraticCurveTo(-4, -4.2, -9, 0);
    var m = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color: 0xdfeae2, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false })
    );
    m.visible = false;
    return m;
  }

  function supplyProp() {
    // 参考图风格：黄蓝补给包装袋
    var grp = new THREE.Group();
    var bag = box(22, 13, 1.6, mat('#e8c13a', 0.82), 0, 0, 0, grp);
    box(22, 3.6, 1.8, mat('#2a7ab8', 0.78), 0, 3.2, 0.2, grp);
    box(20, 1.1, 1.9, mat('#f2f0d8', 0.85), 0, -2.4, 0.2, grp);
    box(6, 5, 1.9, mat('#d8562e', 0.84), -6, -0.5, 0.2, grp);
    grp.userData.bag = bag;
    grp.visible = false;
    return grp;
  }

  function shellProp() {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, 3.4, 6), mat('#b89540', 0.5, 0.6));
    m.visible = false;
    return m;
  }

  // 稳定伪随机（基于格子坐标）
  function hash2(a, b) {
    var h = (a * 374761393 + b * 668265263) >>> 0;
    h = (h ^ (h >> 13)) * 1274126177 >>> 0;
    return ((h ^ (h >> 16)) >>> 0) / 4294967296;
  }

  function updateDecos(cam, TH) {
    var tiles = g('tiles');
    if (!tiles) return;
    var idx = { rock: 0, fish: 0, supply: 0, shell: 0 };
    function take(kind, factory) {
      var p = getPool(B.props[kind], idx[kind]++, factory);
      p.visible = true;
      return p;
    }
    var c0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
    var c1 = Math.min(COLS - 1, Math.ceil((cam.x + VW) / TILE) + 1);
    for (var c = c0; c <= c1; c++) {
      for (var r = 0; r < ROWS; r++) {
        var t = tiles[r * COLS + c];
        if (!t) continue;
        var above = r > 0 ? tiles[(r - 1) * COLS + c] : 0;
        if (above) continue; // 只在裸露顶面放装饰
        var h = hash2(c, r);
        var wx = c * TILE + TILE / 2;
        var wy = -(r * TILE);
        if (h < 0.085) {
          var rk = take('rock', rockProp);
          rk.position.set(wx + (h * 100 % 10) - 5, wy + 3.2, 34);
          rk.rotation.set(h * 7, h * 11, h * 5);
          var rs = 0.6 + h * 4;
          rk.scale.set(rs, rs * 0.7, rs);
        } else if (h < 0.19) {
          var fs = take('fish', fishProp);
          fs.position.set(wx + h * 16 - 8, wy + 4.2, 36);
          fs.rotation.z = (h - 0.14) * 1.4;
          var sc = 0.7 + h;
          fs.scale.setScalar(sc);
        } else if (h < 0.225) {
          var sp = take('supply', supplyProp);
          sp.position.set(wx, wy + 7.4, 38);
          sp.rotation.z = (h - 0.2) * 1.2;
        } else if (h < 0.30) {
          var sh = take('shell', shellProp);
          sh.position.set(wx + h * 18 - 9, wy + 2.6, 35);
          sh.rotation.z = 1.55;
        }
      }
    }
    Object.keys(idx).forEach(function (kind) {
      var arr = B.props[kind];
      for (var q = idx[kind]; q < arr.length; q++) arr[q].visible = false;
    });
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

    var flag = g('flag');
    if (flag && flag.x - cam.x > -200 && flag.x - cam.x < VW + 200) {
      var fg = take('goalFlag', flagProp);
      fg.position.set(flag.x, -flag.y, 16);
      fg.userData.cloth.scale.x = 1 + Math.sin(t) * 0.07;
      fg.userData.cloth.material.color.set(TH.greenD || '#46503a');
    }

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

    var houses = g('keyHouses') || [];
    for (var j = 0; j < houses.length; j++) {
      var h = houses[j];
      if (h.opened || h.x - cam.x < -90 || h.x - cam.x > VW + 90) continue;
      var dp = take('door', doorProp);
      dp.position.set(h.x, -h.y, 10);
      dp.userData.panel.material.color.set(g('cardCol') ? g('cardCol')(h.lv) : '#a06ad0');
    }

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

    var boxes = g('deathBoxes') || [];
    for (var m = 0; m < boxes.length; m++) {
      var db = boxes[m];
      if (db.taken || db.x - cam.x < -60 || db.x - cam.x > VW + 60) continue;
      var bp = take('deathBox', boxProp);
      bp.position.set(db.x + db.w / 2, -(db.y + db.h / 2), 14);
      bp.userData.body.scale.set(db.w - 4, db.h - 4, 1);
    }

    var corpses = g('corpses') || [];
    for (var cc = 0; cc < corpses.length; cc++) {
      var cp = corpses[cc];
      if (cp.x - cam.x < -60 || cp.x - cam.x > VW + 60) continue;
      var corpse = take('corpse', corpseProp);
      corpse.position.set(cp.x + 9, -(cp.y + 20), 14);
      corpse.material.opacity = Math.max(0, 1 - cp.t / 900);
      corpse.material.transparent = true;
    }

    Object.keys(idx).forEach(function (kind) {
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
          place(B.terrain.dirt, nd++, x, y, 0, TILE, TILE, 30);
          var above = r > 0 ? tiles[(r - 1) * COLS + c] : 0;
          if (!above) place(B.terrain.grass, ng++, x, -(r * TILE) - 2.5, 2, TILE, 5, 32);
        } else if (t === 2) {
          place(B.terrain.steel, ns++, x, y, 0, TILE, TILE, 26);
        } else if (t === 3) {
          place(B.terrain.crate, nc++, x, y, 3, TILE - 2, TILE - 2, 30);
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

    B.time += 1;
    B.camera.position.x = cam.x;
    B.camera.position.y = -cam.y;

    // 阴影相机跟随镜头
    if (B.keyLight) {
      B.keyLight.position.x = cam.x + VW / 2 - 300;
      B.keyLight.position.y = -cam.y + VH / 2 + 520;
      B.keyLight.target.position.x = cam.x + VW / 2;
      B.keyLight.target.position.y = -cam.y + VH / 2;
      B.keyLight.target.updateMatrixWorld();
    }

    // 背景视差 + 水面流动
    B.bg.sky.position.x = cam.x + VW / 2;
    B.bg.sky.position.y = -cam.y - VH * 0.5;
    B.bg.harbor.position.x = cam.x * 0.78 + VW / 2;
    B.bg.harbor.position.y = -cam.y - VH * 0.33;
    B.bg.water.position.x = cam.x * 0.62 + VW / 2;
    B.bg.water.position.y = -cam.y - VH * 0.67;
    if (B.bg.water.material.map) {
      B.bg.water.material.map.offset.x = B.time * 0.00035;
      B.bg.water.material.map.offset.y = Math.sin(B.time * 0.008) * 0.004;
    }

    updateTerrain(cam, TH);
    updateProps(cam, TH);
    updateDecos(cam, TH);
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
