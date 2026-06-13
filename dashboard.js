/* ============================================================
   LogLink — dashboard.js
   بلا backend. كل البيانات JS مضمّنة وفي الذاكرة (state).
   العدّادات تُعاد حسبتها كل ثانية من تاريخ اليوم لتبدو حيّة.
   ============================================================ */
(function () {
  "use strict";

  // ----------------------------------------------------------
  // جدول القواعد التجريبي — فترات السماح لكل (ميناء × خط ملاحي).
  // بيانات تجريبية توضيحية، تُستبدل بالتعرفة الرسمية من mawani.gov.sa
  // والخطوط الملاحية. حقلا source و asOfDate يظهران في الواجهة (شفافية).
  // ----------------------------------------------------------
  const RULES = {
    "ميناء الملك عبدالعزيز (الدمام)": {
      "MSC":         { groundFreeDays: 5,  demurrageFreeDays: 5, detentionFreeDays: 7, dailyFineSAR: 280, source: "تجريبي", asOfDate: "2026-06" },
      "Maersk":      { groundFreeDays: 5,  demurrageFreeDays: 4, detentionFreeDays: 8, dailyFineSAR: 300, source: "تجريبي", asOfDate: "2026-06" },
      "CMA CGM":     { groundFreeDays: 5,  demurrageFreeDays: 5, detentionFreeDays: 6, dailyFineSAR: 260, source: "تجريبي", asOfDate: "2026-06" },
      "Hapag-Lloyd": { groundFreeDays: 4,  demurrageFreeDays: 6, detentionFreeDays: 7, dailyFineSAR: 275, source: "تجريبي", asOfDate: "2026-06" }
    },
    "ميناء جدة الإسلامي": {
      "MSC":         { groundFreeDays: 15, demurrageFreeDays: 5, detentionFreeDays: 7, dailyFineSAR: 290, source: "تجريبي", asOfDate: "2026-06" },
      "Maersk":      { groundFreeDays: 14, demurrageFreeDays: 4, detentionFreeDays: 8, dailyFineSAR: 310, source: "تجريبي", asOfDate: "2026-06" },
      "COSCO":       { groundFreeDays: 12, demurrageFreeDays: 5, detentionFreeDays: 6, dailyFineSAR: 250, source: "تجريبي", asOfDate: "2026-06" }
    },
    "ميناء الملك فهد الصناعي (الجبيل)": {
      "CMA CGM":     { groundFreeDays: 6,  demurrageFreeDays: 5, detentionFreeDays: 7, dailyFineSAR: 270, source: "تجريبي", asOfDate: "2026-06" },
      "Hapag-Lloyd": { groundFreeDays: 5,  demurrageFreeDays: 5, detentionFreeDays: 7, dailyFineSAR: 285, source: "تجريبي", asOfDate: "2026-06" }
    }
  };
  const DEFAULT_RULE = { groundFreeDays: 5, demurrageFreeDays: 5, detentionFreeDays: 7, dailyFineSAR: 280, source: "تجريبي (افتراضي)", asOfDate: "2026-06" };

  function getRule(port, line) {
    return (RULES[port] && RULES[port][line]) || DEFAULT_RULE;
  }

  // ----------------------------------------------------------
  // أدوات
  // ----------------------------------------------------------
  const DAY = 86400000;
  const now = () => Date.now();
  const AR = ["٠","١","٢","٣","٤","٥","٦","٧","٨","٩"];
  const toAr = (s) => String(s).replace(/[0-9]/g, (d) => AR[+d]);
  const pad = (n) => String(n).padStart(2, "0");
  const money = (n) => toAr(Math.round(n).toLocaleString("en-US"));
  const daysAgo = (n) => now() - n * DAY;
  const fmtDate = (ts) => {
    const d = new Date(ts);
    return toAr(`${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`);
  };

  // الوقت المتبقّي لعدّاد واحد → {state, text, sub, fine}
  function counterState(unloadTs, freeDays, dailyFine) {
    const freeUntil = unloadTs + freeDays * DAY;
    const remMs = freeUntil - now();
    if (remMs > 0) {
      const remDays = Math.floor(remMs / DAY);
      const rest = remMs % DAY;
      const h = Math.floor(rest / 3600000);
      const m = Math.floor((rest % 3600000) / 60000);
      const s = Math.floor((rest % 60000) / 1000);
      const st = remDays > 3 ? "ok" : "warn";
      return {
        state: st,
        text: `${toAr(remDays)}ي ${toAr(pad(h))}:${toAr(pad(m))}:${toAr(pad(s))}`,
        sub: "متبقٍّ على آخر يوم مجاني",
        fine: 0,
        critical: remMs < 2 * DAY
      };
    }
    const daysOver = Math.ceil(-remMs / DAY);
    const fine = daysOver * dailyFine;
    return {
      state: "over",
      text: `−${money(fine)} ريال`,
      sub: `${toAr(daysOver)} أيام تأخير`,
      fine,
      critical: true
    };
  }

  // ----------------------------------------------------------
  // الحالة (state) — حاويات تجريبية موزّعة لتعطي مزيجًا حيًّا
  // ----------------------------------------------------------
  let seq = 0;
  const mk = (id, bl, port, line, daysSinceUnload) => ({
    id, bl, port, line, unloadTs: daysAgo(daysSinceUnload), _k: seq++
  });

  const state = {
    savedCumulative: 18450, // العنوان الرئيسي (يُعدّ تصاعديًا عند الفتح)
    containers: [
      mk("MSKU1234567", "BL-DMM-90412", "ميناء الملك عبدالعزيز (الدمام)", "MSC",          0),
      mk("MSCU2245118", "BL-DMM-90418", "ميناء الملك عبدالعزيز (الدمام)", "MSC",          1),
      mk("HLBU4451093", "BL-JED-55230", "ميناء جدة الإسلامي",            "MSC",          3),
      mk("CMAU8830561", "BL-DMM-90425", "ميناء الملك عبدالعزيز (الدمام)", "CMA CGM",      2),
      mk("TGHU9001234", "BL-JUB-12010", "ميناء الملك فهد الصناعي (الجبيل)","CMA CGM",      2),
      mk("CAIU5512889", "BL-DMM-90433", "ميناء الملك عبدالعزيز (الدمام)", "Hapag-Lloyd",  3),
      mk("FCIU3344556", "BL-JED-55262", "ميناء جدة الإسلامي",            "Maersk",       6),
      mk("TCLU7788120", "BL-DMM-90440", "ميناء الملك عبدالعزيز (الدمام)", "Maersk",       6),
      mk("OOLU7781200", "BL-DMM-90447", "ميناء الملك عبدالعزيز (الدمام)", "CMA CGM",      7),
      mk("COSU6610342", "BL-JED-55250", "ميناء جدة الإسلامي",            "COSCO",        8),
      mk("MAEU3398007", "BL-JUB-12001", "ميناء الملك فهد الصناعي (الجبيل)","Hapag-Lloyd",  3),
      mk("SEGU4420019", "BL-DMM-90455", "ميناء الملك عبدالعزيز (الدمام)", "MSC",          1)
    ]
  };

  // ----------------------------------------------------------
  // عناصر
  // ----------------------------------------------------------
  const rowsEl = document.getElementById("rows");
  const kActive = document.getElementById("kActive");
  const kCritical = document.getElementById("kCritical");
  const kDwell = document.getElementById("kDwell");
  const kSaved = document.getElementById("kSaved");

  // ----------------------------------------------------------
  // بناء صفّ
  // ----------------------------------------------------------
  function counterCell(c) {
    return `<span class="cdn ${c.state}"><span class="t tabular">${c.text}</span><span class="d">${c.sub}</span></span>`;
  }

  function rowHTML(ct, fresh) {
    const r = getRule(ct.port, ct.line);
    const g = counterState(ct.unloadTs, r.groundFreeDays, r.dailyFineSAR);
    const d = counterState(ct.unloadTs, r.demurrageFreeDays, r.dailyFineSAR);
    const t = counterState(ct.unloadTs, r.detentionFreeDays, r.dailyFineSAR);
    const worst = [g, d, t].some(x => x.state === "over") ? "over"
      : [g, d, t].some(x => x.state === "warn") ? "warn" : "ok";
    const statusTxt = worst === "over" ? "غرامة متراكمة" : worst === "warn" ? "تنبيه — قريب" : "ضمن المهلة";
    return `<tr data-k="${ct._k}" class="${fresh ? "fresh" : ""}">
      <td class="cid">${ct.id}</td>
      <td>${ct.port.replace(/\(.*\)/, "").trim()}</td>
      <td class="line-cell">${ct.line}<span class="src">${r.source} · ${toAr(r.asOfDate)}</span></td>
      <td class="tabular">${fmtDate(ct.unloadTs)}</td>
      <td>${counterCell(g)}</td>
      <td>${counterCell(d)}</td>
      <td>${counterCell(t)}</td>
      <td><span class="status-pill ${worst}">${statusTxt}</span></td>
      <td><button class="row-action" data-letter="${ct._k}">ولّد خطاب اعتراض</button></td>
    </tr>`;
  }

  function renderTable() {
    rowsEl.innerHTML = state.containers.map(ct => rowHTML(ct, false)).join("");
    renderKPIs();
  }

  // تحديث حيّ كل ثانية: نعيد بناء خلايا العدّاد والحالة فقط
  function tick() {
    state.containers.forEach(ct => {
      const tr = rowsEl.querySelector(`tr[data-k="${ct._k}"]`);
      if (!tr) return;
      const r = getRule(ct.port, ct.line);
      const g = counterState(ct.unloadTs, r.groundFreeDays, r.dailyFineSAR);
      const d = counterState(ct.unloadTs, r.demurrageFreeDays, r.dailyFineSAR);
      const t = counterState(ct.unloadTs, r.detentionFreeDays, r.dailyFineSAR);
      const cells = tr.querySelectorAll("td");
      cells[4].innerHTML = counterCell(g);
      cells[5].innerHTML = counterCell(d);
      cells[6].innerHTML = counterCell(t);
      const worst = [g, d, t].some(x => x.state === "over") ? "over"
        : [g, d, t].some(x => x.state === "warn") ? "warn" : "ok";
      const statusTxt = worst === "over" ? "غرامة متراكمة" : worst === "warn" ? "تنبيه — قريب" : "ضمن المهلة";
      cells[7].innerHTML = `<span class="status-pill ${worst}">${statusTxt}</span>`;
    });
    renderKPIs();
  }

  function renderKPIs() {
    kActive.textContent = toAr(state.containers.length);
    let critical = 0, dwellSum = 0;
    state.containers.forEach(ct => {
      const r = getRule(ct.port, ct.line);
      const cs = [
        counterState(ct.unloadTs, r.groundFreeDays, r.dailyFineSAR),
        counterState(ct.unloadTs, r.demurrageFreeDays, r.dailyFineSAR),
        counterState(ct.unloadTs, r.detentionFreeDays, r.dailyFineSAR)
      ];
      if (cs.some(c => c.critical)) critical++;
      dwellSum += (now() - ct.unloadTs) / DAY;
    });
    kCritical.textContent = toAr(critical);
    const avg = state.containers.length ? (dwellSum / state.containers.length) : 0;
    kDwell.textContent = toAr(avg.toFixed(1));
    kSaved.textContent = money(state.savedCumulative);
  }

  // ----------------------------------------------------------
  // عدّاد «الغرامات المتفاداة» التصاعدي عند الفتح
  // ----------------------------------------------------------
  function countUp(el, target, dur) {
    const start = performance.now();
    function step(t) {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = money(target * eased);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ----------------------------------------------------------
  // Modal: إضافة حاوية
  // ----------------------------------------------------------
  const addModal = document.getElementById("addModal");
  const fPort = document.getElementById("fPort");
  const fLine = document.getElementById("fLine");
  const fId = document.getElementById("fId");
  const fDate = document.getElementById("fDate");

  function fillPorts() {
    fPort.innerHTML = Object.keys(RULES).map(p => `<option>${p}</option>`).join("");
    fillLines();
  }
  function fillLines() {
    const lines = Object.keys(RULES[fPort.value] || {});
    fLine.innerHTML = lines.map(l => `<option>${l}</option>`).join("");
  }
  fPort.addEventListener("change", fillLines);

  function openModal(m) { m.classList.add("open"); }
  function closeModal(m) { m.classList.remove("open"); }

  document.getElementById("addBtn").addEventListener("click", () => {
    fId.value = "";
    const today = new Date();
    fDate.value = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    openModal(addModal);
    fId.focus();
  });

  document.getElementById("saveContainer").addEventListener("click", () => {
    const id = (fId.value || "").trim().toUpperCase() || `NEWU${Math.floor(1000000 + Math.random() * 9000000)}`;
    const port = fPort.value;
    const line = fLine.value;
    const dateVal = fDate.value ? new Date(fDate.value + "T08:00:00").getTime() : now();
    const ct = { id, bl: `BL-NEW-${Math.floor(10000 + Math.random() * 89999)}`, port, line, unloadTs: dateVal, _k: seq++ };
    state.containers.unshift(ct);
    // أدرج الصف الجديد في الأعلى بحركة تمييز
    rowsEl.insertAdjacentHTML("afterbegin", rowHTML(ct, true));
    renderKPIs();
    closeModal(addModal);
  });

  // ----------------------------------------------------------
  // Modal: خطاب الاعتراض
  // ----------------------------------------------------------
  const letterModal = document.getElementById("letterModal");
  const letterBody = document.getElementById("letterBody");

  function buildLetter(ct) {
    const r = getRule(ct.port, ct.line);
    // نحسب أكبر مهلة متجاوَزة لذكر المبلغ في الخطاب
    const items = [
      { name: "أرضيات الميناء", st: counterState(ct.unloadTs, r.groundFreeDays, r.dailyFineSAR), free: r.groundFreeDays },
      { name: "تأخير الحاوية", st: counterState(ct.unloadTs, r.demurrageFreeDays, r.dailyFineSAR), free: r.demurrageFreeDays },
      { name: "احتجاز الحاوية", st: counterState(ct.unloadTs, r.detentionFreeDays, r.dailyFineSAR), free: r.detentionFreeDays }
    ];
    const over = items.filter(i => i.st.state === "over");
    const totalFine = over.reduce((s, i) => s + i.st.fine, 0);
    const overLines = over.length
      ? over.map(i => `   • ${i.name}: ${i.st.sub.replace("تأخير", "تأخير بعد فترة سماح " + toAr(i.free) + " أيام")} — مبلغ تقديري ${money(i.st.fine)} ريال`).join("\n")
      : "   • لا توجد مهلة متجاوَزة حتى تاريخه — يُقدَّم الطلب احترازيًا قبل احتراق المهلة.";

    return `التاريخ: ${fmtDate(now())}

إلى: إدارة ${ct.port}
       والخط الملاحي ${ct.line}

الموضوع: طلب إعفاء/اعتراض على رسوم تأخير الحاوية رقم ${ct.id}

السادة الكرام،
بالإشارة إلى الحاوية رقم (${ct.id}) الواردة ببوليصة الشحن رقم (${ct.bl})، والتي تم تفريغها بتاريخ ${fmtDate(ct.unloadTs)} عبر ${ct.port}، نتقدّم بطلب إعفاء/مراجعة للرسوم التالية:

${overLines}

   المبلغ الإجمالي محل الاعتراض: ${money(totalFine)} ريال (تقديري — بيانات تجريبية).

ونوضّح أن التأخير نتج عن ظروف خارجة عن إرادة المستورد، ونطلب النظر في الإعفاء وفق التعاميم المعمول بها لدى الهيئة العامة للموانئ، مع استعدادنا لتقديم المستندات المؤيّدة.

شاكرين لكم حسن تعاونكم،
مكتب الخليج للتخليص الجمركي
عبر منصة LogLink`;
  }

  rowsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-letter]");
    if (!btn) return;
    const k = +btn.getAttribute("data-letter");
    const ct = state.containers.find(c => c._k === k);
    if (!ct) return;
    letterBody.textContent = buildLetter(ct);
    openModal(letterModal);
  });

  document.getElementById("copyLetter").addEventListener("click", async () => {
    const text = letterBody.textContent;
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      // بديل عند منع الحافظة
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (e2) {}
      document.body.removeChild(ta);
    }
    const toast = document.getElementById("copyToast");
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 1800);
  });

  // إغلاق أي Modal
  document.querySelectorAll("[data-close]").forEach(b =>
    b.addEventListener("click", () => { closeModal(addModal); closeModal(letterModal); })
  );
  document.querySelectorAll(".modal-backdrop").forEach(bd =>
    bd.addEventListener("click", (e) => { if (e.target === bd) closeModal(bd); })
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeModal(addModal); closeModal(letterModal); }
  });

  // ----------------------------------------------------------
  // إقلاع
  // ----------------------------------------------------------
  fillPorts();
  renderTable();
  countUp(document.getElementById("avoided"), state.savedCumulative, 1400);
  setInterval(tick, 1000);
})();
