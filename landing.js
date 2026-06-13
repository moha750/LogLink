/* ============================================================
   LogLink — landing.js  (قصة عمودية + مشهد 3D مفصّل، Three.js r128)
   نمذجة أدق: حاوية بطلة بتمويج معدني وأركان مصبوبة وباب، هيكل سفينة
   انسيابي (Extrude)، رافعة جسرية حديثة، سماء حقيقية تنعكس على الماء،
   إضاءة وظلال وضباب، وتدرّج إنذاري. الكاميرا تتبع نزول الحاوية عموديًا
   وتتكيّف مع شاشة الجوال. النصوص داخل الألواح (لا تختفي على الجوال).
   ============================================================ */
(function () {
  "use strict";

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const remap = (v, i0, i1) => clamp((v - i0) / (i1 - i0), 0, 1);
  const ease = (t) => t * t * (3 - 2 * t);
  const lerp3 = (a, b, t) => [lerp(a[0],b[0],t), lerp(a[1],b[1],t), lerp(a[2],b[2],t)];

  const AR = ["٠","١","٢","٣","٤","٥","٦","٧","٨","٩"];
  const toAr = (s) => String(s).replace(/[0-9]/g, (d) => AR[+d]);
  const pad = (n) => String(n).padStart(2, "0");
  const fmtMoney = (n) => toAr(Math.round(n).toLocaleString("en-US"));
  const hhmmss = (sec) => {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec/3600), m = Math.floor((sec%3600)/60), s = sec%60;
    return toAr(`${pad(h)}:${pad(m)}:${pad(s)}`);
  };
  function blend(c1, c2, t) {
    const a = parseInt(c1.slice(1),16), b = parseInt(c2.slice(1),16);
    const r = Math.round(lerp((a>>16)&255,(b>>16)&255,t));
    const g = Math.round(lerp((a>>8)&255,(b>>8)&255,t));
    const bl = Math.round(lerp(a&255,b&255,t));
    return `rgb(${r},${g},${bl})`;
  }

  /* ---------- عناصر ---------- */
  const nav = document.getElementById("nav");
  const sky = document.getElementById("sky");
  const alarmTint = document.getElementById("alarmTint");
  const story = document.getElementById("top");
  const viz = document.getElementById("stage");
  const canvas = document.getElementById("gl");
  const fineMeter = document.getElementById("fineMeter");
  const fineNum = document.getElementById("fineNum");
  const fineLbl = document.getElementById("fineLbl");
  const panels = Array.from(document.querySelectorAll(".panel"));

  const CALM_TOP = "#11375e", CALM_MID = "#0d2747";
  const ALARM_TOP = "#3a1414", ALARM_MID = "#240c0c";

  const COUNTERS = [
    { el: document.getElementById("c0"), sec: 5*3600 },
    { el: document.getElementById("c1"), sec: 7*3600 + 12*60 },
    { el: document.getElementById("c2"), sec: 10*3600 + 45*60 },
  ];
  let countersTicking = false;
  function startCountersTick() {
    if (countersTicking) return;
    countersTicking = true;
    setInterval(() => {
      COUNTERS.forEach((c) => { if (c.sec > 0) c.sec -= 1; if (c.el) c.el.textContent = hhmmss(c.sec); });
    }, 1000);
  }

  function observePanels() {
    if (!("IntersectionObserver" in window)) {
      panels.forEach(p => p.classList.add("in")); startCountersTick(); return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          if (e.target.dataset.scene === "2") startCountersTick();
        }
      });
    }, { threshold: 0.4 });
    panels.forEach(p => io.observe(p));
  }

  function updateDynamic(p) {
    const tense = remap(p, 0.50, 0.68);
    const calmBack = remap(p, 0.68, 0.78);
    const alarm = clamp(tense - calmBack, 0, 1);
    if (sky) {
      sky.style.setProperty("--sky-top", alarm > 0 ? blend(CALM_TOP, ALARM_TOP, alarm) : CALM_TOP);
      sky.style.setProperty("--sky-mid", alarm > 0 ? blend(CALM_MID, ALARM_MID, alarm) : CALM_MID);
    }
    if (alarmTint) alarmTint.style.opacity = String(alarm * 0.62);
    if (p >= 0.68) {
      fineMeter.classList.add("saved"); fineLbl.textContent = "وفّرت"; fineNum.textContent = fmtMoney(2400);
    } else {
      fineMeter.classList.remove("saved"); fineLbl.textContent = "الغرامة المتراكمة";
      fineNum.textContent = fmtMoney(lerp(0, 2400, ease(tense)));
    }
    nav.classList.toggle("scrolled", window.scrollY > 40);
    return { alarm, tense };
  }

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function webglOK() {
    if (!window.THREE) return false;
    try { const c = document.createElement("canvas"); return !!(c.getContext("webgl") || c.getContext("experimental-webgl")); }
    catch (e) { return false; }
  }

  /* ============================================================
     المشهد
     ============================================================ */
  const Scene = (function () {
    let renderer, scene, camera, sun, hemi, rim;
    let sea, seaPos, seaNrm, seaComps;
    let ship, trolley, carrier, cableA, cableB, stack;
    let portrait = false, mobile = false;

    const SHIP_Z = -46, BERTH_X = 16, ENTER_X = 108;
    const PICK_Z = SHIP_Z, LAND_Z = 16, LAND_X = 0;
    const GRAB_Y = 15, HIGH_Y = 38, REST_Y = 4.4;
    const CH = { l: 14, h: 6, w: 8 };

    const C_CALM_SUN = [0.80, 0.88, 1.0], C_ALARM_SUN = [1.0, 0.42, 0.36];
    const C_CALM_FOG = [0.11, 0.20, 0.31], C_ALARM_FOG = [0.22, 0.08, 0.08];
    const COL = [0x9c3b2e, 0x2f6f8f, 0x4f7a3a, 0x8a6d2f, 0x55606e, 0x7a3a4b, 0xb06a2e];

    /* ---- مواد وأشكال ---- */
    function std(color, o) {
      o = o || {};
      return new THREE.MeshStandardMaterial({
        color, metalness: o.metal != null ? o.metal : 0.2, roughness: o.rough != null ? o.rough : 0.65,
        emissive: o.em || 0x000000, emissiveIntensity: o.emI != null ? o.emI : 1,
        envMapIntensity: o.envI != null ? o.envI : 1,
      });
    }
    function mesh(geo, mat, cast, recv) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast !== false; m.receiveShadow = recv !== false;
      return m;
    }
    function box(w, h, d, color, o) { o = o || {}; return mesh(new THREE.BoxGeometry(w, h, d), std(color, o), o.cast, o.recv); }
    function roundedRect(w, h, r) {
      const s = new THREE.Shape(); const x = -w/2, y = -h/2;
      s.moveTo(x+r, y); s.lineTo(x+w-r, y); s.quadraticCurveTo(x+w, y, x+w, y+r);
      s.lineTo(x+w, y+h-r); s.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
      s.lineTo(x+r, y+h); s.quadraticCurveTo(x, y+h, x, y+h-r);
      s.lineTo(x, y+r); s.quadraticCurveTo(x, y, x+r, y); return s;
    }
    function roundedBoxGeo(w, h, d, r) {
      r = Math.max(0.02, Math.min(r, w/2 - 0.02, h/2 - 0.02));
      const bev = Math.min(0.3, r*0.8, d*0.22);
      const geo = new THREE.ExtrudeGeometry(roundedRect(w, h, r), {
        depth: Math.max(0.1, d - 2*bev), bevelEnabled: true,
        bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 4,
      });
      geo.center(); return geo;
    }
    function rbox(w, h, d, r, color, o) { o = o || {}; return mesh(roundedBoxGeo(w, h, d, r), std(color, o), o.cast, o.recv); }
    function addEdges(m, op) {
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry),
        new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: op || 0.16 })));
    }
    function darker(hex, f) {
      const r = ((hex>>16)&255)*f, g = ((hex>>8)&255)*f, b = (hex&255)*f;
      return (r<<16 | g<<8 | b) & 0xffffff ? (Math.round(r)<<16)|(Math.round(g)<<8)|Math.round(b) : 0;
    }

    /* ---- حاوية ---- */
    function makeContainer(color, detail) {
      const g = new THREE.Group();
      const body = rbox(CH.l, CH.h, CH.w, 0.3, color, { rough: 0.5, metal: 0.3, envI: 1.1 });
      g.add(body);
      // أركان مصبوبة (لا تُلقي ظلًا — حفاظ على الأداء)
      const cc = std(0x10161d, { rough: 0.6, metal: 0.5 });
      [[-1,-1,-1],[1,-1,-1],[-1,1,-1],[1,1,-1],[-1,-1,1],[1,-1,1],[-1,1,1],[1,1,1]].forEach(s => {
        const k = mesh(new THREE.BoxGeometry(0.9,0.9,0.9), cc, false);
        k.position.set(s[0]*(CH.l/2-0.2), s[1]*(CH.h/2-0.2), s[2]*(CH.w/2-0.2)); g.add(k);
      });
      // تمويج معدني على الجانبين الطويلين
      if (detail >= 1) {
        const ridgeMat = std(darker(color, 0.84), { rough: 0.6, metal: 0.28 });
        const step = detail >= 2 ? 1.25 : 2.1;
        for (let x = -CH.l/2 + 1; x <= CH.l/2 - 1; x += step) {
          [1, -1].forEach(sz => {
            const rdg = mesh(new THREE.BoxGeometry(0.42, CH.h*0.82, 0.34), ridgeMat, false);
            rdg.position.set(x, 0, sz*(CH.w/2 + 0.02)); g.add(rdg);
          });
        }
      }
      // باب + قضبان غلق + مقابض (للبطلة)
      if (detail >= 2) {
        const endMat = std(darker(color, 0.9), { rough: 0.55, metal: 0.3 });
        const door = mesh(new THREE.BoxGeometry(0.4, CH.h*0.92, CH.w*0.94), endMat, false);
        door.position.x = CH.l/2 + 0.12; g.add(door);
        const barMat = std(0x222a33, { rough: 0.4, metal: 0.6 });
        [-2.2, -0.75, 0.75, 2.2].forEach(z => {
          const bar = mesh(new THREE.CylinderGeometry(0.14, 0.14, CH.h*0.84, 8), barMat, false);
          bar.position.set(CH.l/2 + 0.3, 0, z); g.add(bar);
          const handle = mesh(new THREE.BoxGeometry(0.5, 0.5, 0.18), barMat, false);
          handle.position.set(CH.l/2 + 0.42, 0.4, z); g.add(handle);
        });
      }
      // سكك علوية
      [1, -1].forEach(sz => {
        const rail = mesh(new THREE.BoxGeometry(CH.l*0.98, 0.28, 0.4), std(darker(color,0.8),{rough:0.6}), false);
        rail.position.set(0, CH.h/2 - 0.02, sz*(CH.w/2 - 0.35)); g.add(rail);
      });
      return g;
    }

    /* ---- سماء + خريطة بيئة (انعكاسات حقيقية) ---- */
    function buildSkyEnv() {
      try {
        const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 512;
        const g = cv.getContext("2d");
        const grad = g.createLinearGradient(0, 0, 0, 512);
        grad.addColorStop(0.00, "#081d36");
        grad.addColorStop(0.34, "#1c4b72");
        grad.addColorStop(0.52, "#3f6a92");
        grad.addColorStop(0.60, "#5b81a3");   // وهج الأفق (بارد)
        grad.addColorStop(0.66, "#3a5b7c");
        grad.addColorStop(1.00, "#0c2238");
        g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
        // شمس باهتة (باردة)
        const sg = g.createRadialGradient(760, 250, 4, 760, 250, 120);
        sg.addColorStop(0, "rgba(205,224,242,0.55)"); sg.addColorStop(1, "rgba(205,224,242,0)");
        g.fillStyle = sg; g.fillRect(620, 120, 280, 260);
        const tex = new THREE.CanvasTexture(cv);
        tex.mapping = THREE.EquirectangularReflectionMapping;
        scene.background = tex;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(tex);
        scene.environment = rt.texture;
        pmrem.dispose();
      } catch (e) { scene.background = new THREE.Color(0x12304f); }
    }

    function buildSea(segments) {
      const geo = new THREE.PlaneGeometry(1200, 1200, segments, segments);
      geo.rotateX(-Math.PI/2);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x0b3147, metalness: 0.04, roughness: 0.12, envMapIntensity: 1.25,
        emissive: 0x05101c, emissiveIntensity: 0.3,
      });
      sea = mesh(geo, mat, false, true);
      sea.position.set(0, -0.35, -590); // ينتهي الماء عند حافة الرصيف (لا ماء تحت الرصيف)
      scene.add(sea);
      seaPos = geo.attributes.position; seaNrm = geo.attributes.normal;
      const dir = (x,z) => { const l = Math.hypot(x,z)||1; return [x/l, z/l]; };
      seaComps = [
        { d: dir(1,0.15), amp: 0.62, len: 34, sp: 0.85 },
        { d: dir(0.5,1),  amp: 0.36, len: 21, sp: 1.2 },
        { d: dir(-0.7,0.5),amp:0.2,  len: 12, sp: 1.7 },
        { d: dir(0.2,-1), amp: 0.12, len: 7.5, sp: 2.2 },
        { d: dir(-0.3,-0.6),amp:0.07,len: 4.5, sp: 2.9 },
      ].map(c => Object.assign(c, { k: (2*Math.PI)/c.len }));
    }
    function updateSea(t) {
      const P = seaPos.array, N = seaNrm.array;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], z = P[i+2];
        let h = 0, dx = 0, dz = 0;
        for (let j = 0; j < seaComps.length; j++) {
          const c = seaComps[j];
          const ph = c.k*(c.d[0]*x + c.d[1]*z) + c.sp*t;
          const s = Math.sin(ph), co = Math.cos(ph);
          h += c.amp*s; dx += c.amp*c.k*c.d[0]*co; dz += c.amp*c.k*c.d[1]*co;
        }
        P[i+1] = h;
        const nx = -dx, nz = -dz, inv = 1/Math.hypot(nx,1,nz);
        N[i] = nx*inv; N[i+1] = inv; N[i+2] = nz*inv;
      }
      seaPos.needsUpdate = true; seaNrm.needsUpdate = true;
    }

    function buildQuay() {
      const quay = box(170, 2.8, 74, 0x3f4953, { rough: 0.95, metal: 0.04, recv: true });
      quay.position.set(0, 0.0, 46); scene.add(quay); // السطح عند y≈1.4 فوق قمم الموج
      // حافة كهرمانية + خط أمان
      const edge = box(170, 0.7, 1.6, 0x3D9BE0, { rough: 0.5, metal: 0.2, cast: false });
      edge.position.set(0, 1.7, 9.2); scene.add(edge);
      const line = box(170, 0.06, 0.5, 0xe8eef2, { rough: 0.8, cast: false });
      line.position.set(0, 1.45, 14); scene.add(line);
      // مرابط
      for (let x = -60; x <= 60; x += 20) {
        const b = rbox(1.8, 2.6, 1.8, 0.5, 0x2a323b, { rough: 0.5, metal: 0.55, cast: false });
        b.position.set(x, 1.7, 12); scene.add(b);
      }
      // مصدّات مطاطية على الحافة
      for (let x = -60; x <= 60; x += 30) {
        const f = mesh(new THREE.CylinderGeometry(0.7, 0.9, 2.2, 10), std(0x14181d,{rough:0.85}), false);
        f.rotation.z = Math.PI/2; f.position.set(x, 0.4, 9); scene.add(f);
      }
    }

    function buildShip() {
      ship = new THREE.Group();
      // هيكل انسيابي عبر Extrude (مقدمة مائلة + مؤخرة)
      const s = new THREE.Shape();
      s.moveTo(33, -3); s.lineTo(33, 7); s.lineTo(-22, 7);
      s.lineTo(-31, 4); s.lineTo(-34, -0.5); s.lineTo(-31, -3);
      s.lineTo(-27, -3.7); s.lineTo(29, -3.7); s.closePath();
      const hullGeo = new THREE.ExtrudeGeometry(s, { depth: 18, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 2, curveSegments: 2 });
      hullGeo.center();
      const hull = mesh(hullGeo, std(0x232c37, { rough: 0.42, metal: 0.55, envI: 0.9 }));
      ship.add(hull);
      // خط الماء الأحمر
      const boot = box(66, 1.7, 19.1, 0x7a2b2b, { rough: 0.6, cast: false });
      boot.position.y = -2.1; ship.add(boot);
      // سطح
      const deck = box(60, 0.6, 17.4, 0x39434f, { rough: 0.8, cast: false });
      deck.position.set(2, 7.2, 0); ship.add(deck);
      // مبنى السكن (مؤخرة +X) بنوافذ
      const acc = rbox(10, 13, 15.5, 0.5, 0xccd4dc, { rough: 0.4, metal: 0.2, envI: 1 });
      acc.position.set(25, 13.8, 0); ship.add(acc);
      for (let r = 0; r < 4; r++) {
        const win = box(9, 0.9, 16, 0x10202e, { rough: 0.08, metal: 0.1, envI: 1.5, cast: false });
        win.position.set(25, 11 + r*2.4, 0); ship.add(win);
      }
      // مدخنة + شعار كهرماني
      const funnel = rbox(3.8, 6.5, 4.6, 0.6, 0x1b2530, { rough: 0.55 });
      funnel.position.set(28.5, 21, 0); ship.add(funnel);
      const band = box(4, 1.6, 4.8, 0x3D9BE0, { rough: 0.5, cast: false, em: 0x3D9BE0, emI: 0.25 });
      band.position.set(28.5, 22, 0); ship.add(band);
      // حاويات السطح (طبقتان)
      let ci = 0;
      for (let gx = -27; gx <= 18; gx += 7.4) {
        for (let gz = -5.7; gz <= 5.7; gz += 5.7) {
          const a = rbox(7, 5, 5.2, 0.18, COL[ci++ % COL.length], { rough: 0.62, metal: 0.25 });
          a.position.set(gx, 10, gz); ship.add(a);
          if (((gx+gz)|0) % 2 === 0) {
            const b = rbox(7, 5, 5.2, 0.18, COL[ci++ % COL.length], { rough: 0.62, metal: 0.25 });
            b.position.set(gx, 15.2, gz); ship.add(b);
          }
        }
      }
      // درابزين السطح
      [1,-1].forEach(sz => {
        const rail = box(58, 0.12, 0.12, 0x9aa6b0, { rough: 0.5, cast: false });
        rail.position.set(2, 8.4, sz*8.6); ship.add(rail);
      });
      ship.position.set(ENTER_X, 0, SHIP_Z);
      scene.add(ship);
    }

    function buildCrane() {
      const crane = new THREE.Group();
      const steel = { rough: 0.4, metal: 0.62, envI: 0.9 };
      const sc = 0x8b96a0, amber = 0x3D9BE0;
      const legTop = 46;
      // أرجل تقف على الرصيف (صفّان: بحري z=14 / يابسة z=34)
      [[-13,14],[13,14],[-13,34],[13,34]].forEach(([lx,lz]) => {
        const leg = rbox(3, legTop, 3, 0.5, sc, steel);
        leg.position.set(lx, legTop/2 + 1.4, lz); crane.add(leg);
        const warn = box(3.2, 3, 3.2, amber, { rough: 0.5, cast: false, em: amber, emI: 0.15 });
        warn.position.set(lx, 3, lz); crane.add(warn);
        const wheel = mesh(new THREE.CylinderGeometry(1, 1, 1.4, 12), std(0x14181d,{rough:0.8}), false);
        wheel.rotation.x = Math.PI/2; wheel.position.set(lx, 0.6, lz); crane.add(wheel);
      });
      // عوارض علوية تربط الأرجل (عرضية وطولية)
      [14,34].forEach(lz => { const tb = rbox(30, 2.6, 3, 0.4, sc, steel); tb.position.set(0, legTop + 1.4, lz); crane.add(tb); });
      [-13,13].forEach(lx => { const sb = rbox(3, 2.6, 22, 0.4, sc, steel); sb.position.set(lx, legTop + 1.4, 24); crane.add(sb); });
      // العارضة فوق الماء (z سالب) مع مراجعة خلفية
      const boom = rbox(5, 3, 102, 0.5, sc, steel); boom.position.set(0, legTop + 3.6, -8); crane.add(boom);
      // برج وشدّات
      const apex = rbox(3, 16, 3, 0.5, sc, steel); apex.position.set(0, legTop + 12, 22); crane.add(apex);
      const stayF = mesh(new THREE.CylinderGeometry(0.35,0.35,72,8), std(sc,steel));
      stayF.position.set(0, legTop + 11, -16); stayF.rotation.x = -1.0; crane.add(stayF);
      const stayB = mesh(new THREE.CylinderGeometry(0.3,0.3,30,8), std(sc,steel));
      stayB.position.set(0, legTop + 11, 36); stayB.rotation.x = 0.95; crane.add(stayB);
      // غرفة آلات (يابسة) + كابينة المشغّل الزجاجية (بحرية)
      const house = rbox(10, 6, 12, 0.6, 0x6f7a85, steel); house.position.set(0, legTop + 5, 40); crane.add(house);
      const cab = rbox(4, 4, 4, 0.5, 0x0c1a26, { rough: 0.06, metal: 0.2, envI: 1.6, em: 0x0a1a2f, emI: 0.2 });
      cab.position.set(6.5, legTop, 6); crane.add(cab);

      crane.position.set(0, 0, 0);
      scene.add(crane);

      // العربة + الكوابل + الحاوية البطلة
      trolley = rbox(7, 3.2, 8, 0.4, amber, { rough: 0.5, metal: 0.35, em: amber, emI: 0.12 });
      const cm = std(0x222a33, { rough: 0.5, metal: 0.6 });
      const cg = new THREE.CylinderGeometry(0.22, 0.22, 1, 6);
      cableA = mesh(cg, cm, false); cableB = mesh(cg, cm, false);
      carrier = makeContainer(0x3D9BE0, 2);
      const spreader = box(2.2, 0.9, CH.w + 2.4, 0x1b2530, { rough: 0.45, metal: 0.5, cast: false });
      spreader.position.y = CH.h/2 + 1; carrier.add(spreader);
      scene.add(trolley); scene.add(cableA); scene.add(cableB); scene.add(carrier);
    }
    function setCable(cyl, x, topY, botY, z) {
      const len = Math.max(0.1, topY - botY);
      cyl.position.set(x, (topY+botY)/2, z); cyl.scale.set(1, len, 1);
    }

    function buildStack() {
      stack = new THREE.Group();
      const base = { x: -48, z: 26 };
      let ci = 0;
      for (let r = 0; r < 3; r++) {
        const cols = 3 - (r > 1 ? 1 : 0);
        for (let c = 0; c < cols; c++) {
          const bx = makeContainer(COL[ci++ % COL.length], 1);
          bx.position.set(base.x + c*9, 1 + CH.h/2 + r*CH.h, base.z - r*1.2);
          stack.add(bx);
        }
      }
      stack.visible = false;
      scene.add(stack);
    }

    function buildLights() {
      hemi = new THREE.HemisphereLight(0xbcd6f0, 0x14202c, 0.55); scene.add(hemi);
      scene.add(new THREE.AmbientLight(0x33465c, 0.25));
      sun = new THREE.DirectionalLight(0xfff2dc, 1.5);
      sun.position.set(78, 98, 60); sun.castShadow = true;
      sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
      sun.shadow.camera.near = 1; sun.shadow.camera.far = 360;
      sun.shadow.camera.left = -130; sun.shadow.camera.right = 130;
      sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
      sun.shadow.bias = -0.0006;
      scene.add(sun); scene.add(sun.target);
      rim = new THREE.DirectionalLight(0x6f9fd6, 0.4);
      rim.position.set(-64, 44, -76); scene.add(rim);
    }

    const KEYS = [
      { p: 0.00, pos: [42, 22, 64], tgt: [6, 8, -18] },
      { p: 0.18, pos: [32, 15, 54], tgt: [3, 8, -34] },
      { p: 0.40, pos: [28, 24, 38], tgt: [2, 20, -12] },
      { p: 0.50, pos: [26, 16, 28], tgt: [0, 6, 16] },
      { p: 0.60, pos: [22, 11, 22], tgt: [0, 4.4, 16] },
      { p: 0.78, pos: [26, 16, 48], tgt: [2, 8, 8] },
      { p: 1.00, pos: [46, 28, 74], tgt: [0, 12, -12] },
    ];
    function camAt(p) {
      let a = KEYS[0], b = KEYS[KEYS.length-1];
      for (let i = 0; i < KEYS.length-1; i++) {
        if (p >= KEYS[i].p && p <= KEYS[i+1].p) { a = KEYS[i]; b = KEYS[i+1]; break; }
      }
      const t = ease(remap(p, a.p, b.p));
      let pos = lerp3(a.pos, b.pos, t), tgt = lerp3(a.tgt, b.tgt, t);
      if (portrait) {
        const dx = pos[0]-tgt[0], dy = pos[1]-tgt[1], dz = pos[2]-tgt[2];
        pos = [tgt[0]+dx*1.45, tgt[1]+dy*1.2+5, tgt[2]+dz*1.45];
      }
      return { pos, tgt };
    }

    function applyGrade(alarm) {
      const fog = lerp3(C_CALM_FOG, C_ALARM_FOG, alarm);
      scene.fog.color.setRGB(fog[0], fog[1], fog[2]);
      const sc = lerp3(C_CALM_SUN, C_ALARM_SUN, alarm);
      sun.color.setRGB(sc[0], sc[1], sc[2]);
      sun.intensity = lerp(1.5, 0.78, alarm);
      hemi.intensity = lerp(0.55, 0.32, alarm);
      renderer.toneMappingExposure = lerp(0.92, 0.85, alarm);
    }

    function setState(p, dyn, t) {
      const sail = ease(remap(p, 0.10, 0.26));
      ship.position.x = lerp(ENTER_X, BERTH_X, sail);
      ship.position.y = Math.sin(t*0.85)*0.35;
      ship.rotation.z = Math.sin(t*0.65)*0.012;

      const u = remap(p, 0.28, 0.50);
      const show = u > 0;
      trolley.visible = show; cableA.visible = show; cableB.visible = show; carrier.visible = show;
      if (show) {
        let z, y;
        if (u < 0.30) { z = PICK_Z; y = lerp(GRAB_Y, HIGH_Y, ease(u/0.30)); }
        else if (u < 0.60) { z = lerp(PICK_Z, LAND_Z, ease((u-0.30)/0.30)); y = HIGH_Y; }
        else { z = LAND_Z; y = lerp(HIGH_Y, REST_Y, ease((u-0.60)/0.40)); }
        carrier.position.set(LAND_X, y, z);
        carrier.rotation.y = Math.sin(t*0.6) * (y > REST_Y + 1 ? 0.03 : 0);
        trolley.position.set(LAND_X, 47.5, z);
        const topY = y + CH.h/2 + 1.4;
        setCable(cableA, LAND_X - 2.8, 46.5, topY, z);
        setCable(cableB, LAND_X + 2.8, 46.5, topY, z);
      }

      // تكدّس الخلفية ينمو بنعومة وبتتابع (لا ظهور مفاجئ)
      const grow = ease(remap(p, 0.46, 0.64));
      stack.visible = grow > 0.001;
      if (stack.visible) stack.children.forEach((c, i) => c.scale.setScalar(ease(clamp(grow*1.3 - i*0.06, 0, 1))));

      applyGrade(dyn.alarm);

      const c = camAt(p);
      const sway = Math.sin(t*0.4)*0.4;
      camera.position.set(c.pos[0] + sway, c.pos[1], c.pos[2]);
      camera.lookAt(c.tgt[0], c.tgt[1], c.tgt[2]);
    }

    function size() {
      const w = viz.clientWidth, h = viz.clientHeight;
      portrait = (w / h) < 0.95;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
    }

    function init() {
      mobile = Math.min(window.innerWidth, window.innerHeight) < 760;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x1c344f, 70, 420);
      camera = new THREE.PerspectiveCamera(52, 1, 0.5, 2000);

      buildLights();
      buildSkyEnv();
      buildSea(mobile ? 96 : 130);
      buildQuay();
      buildShip();
      buildCrane();
      buildStack();
      size();
      window.addEventListener("resize", size);
    }
    function render() { renderer.render(scene, camera); }
    return { init, setState, render, updateSea };
  })();

  /* ============================================================
     الربط
     ============================================================ */
  let curP = 0, inView = true;
  function computeP() {
    const rect = story.getBoundingClientRect();
    const total = story.offsetHeight - window.innerHeight;
    const scrolled = clamp(-rect.top, 0, total);
    inView = rect.top < window.innerHeight && rect.bottom > 0;
    return total > 0 ? scrolled / total : 0;
  }

  function start3D() {
    Scene.init(); observePanels();
    const clock = new THREE.Clock();
    function loop() {
      requestAnimationFrame(loop);
      if (!inView) return;
      const t = clock.getElapsedTime();
      Scene.updateSea(t);
      const dyn = updateDynamic(curP);
      Scene.setState(curP, dyn, t);
      Scene.render();
    }
    loop();
    window.addEventListener("scroll", () => { curP = computeP(); }, { passive: true });
    window.addEventListener("resize", () => { curP = computeP(); });
    curP = computeP();
  }

  function startStatic3D() {
    document.body.classList.add("reduced");
    Scene.init(); observePanels();
    panels.forEach(p => p.classList.add("in")); startCountersTick();
    const P = 0.45, dyn = { alarm: 0, tense: 0 };
    updateDynamic(P); Scene.updateSea(1.2); Scene.setState(P, dyn, 1.2); Scene.render();
    window.addEventListener("resize", () => { Scene.setState(P, dyn, 1.2); Scene.render(); });
  }

  function startNoGL() {
    document.body.classList.add("no-gl", "reduced");
    panels.forEach(p => p.classList.add("in")); startCountersTick();
    updateDynamic(0.45);
  }

  /* الهيدر يُخفى تمامًا طوال قسم القصة، ويعود في بقية الأقسام.
     مستقلّ عن وضع المشهد وحلقة الرسم (قصة 3D / اختزال الحركة / بدون WebGL). */
  function syncNav() {
    const inStory = story.getBoundingClientRect().bottom > 0;
    nav.classList.toggle("nav-hidden", inStory);
    nav.classList.toggle("scrolled", window.scrollY > 40);
  }
  window.addEventListener("scroll", syncNav, { passive: true });
  window.addEventListener("resize", syncNav);
  syncNav();

  if (!webglOK()) startNoGL();
  else if (reduced) startStatic3D();
  else start3D();
})();
