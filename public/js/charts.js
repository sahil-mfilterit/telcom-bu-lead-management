'use strict';

window.TBUCharts = (function () {
  const { esc, fmtDate, fmtMoney, pct } = window.TBU;

  function barChart(host, labels, series, line, lineLabel) {
    if (!host) return;
    host.innerHTML = '';
    const W = host.clientWidth || 580;
    const H = host.clientHeight || 250;
    const pl = 40, pr = 12, pt = 14, pb = 30;
    const iw = W - pl - pr;
    const ih = H - pt - pb;

    const tot = labels.map((_, i) => series.reduce((s, x) => s + (x.v[i] || 0), 0));
    const max = Math.max(1, ...tot, ...(line ? line.v : []));
    const nice = Math.max(2, Math.ceil(max / 2) * 2);
    const step = iw / Math.max(1, labels.length);
    const bw = Math.min(44, step * 0.56);

    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(host.id)}">`;
    for (const f of [0, 0.5, 1]) {
      const y = pt + ih - ih * f;
      s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" style="stroke:var(--line)" stroke-dasharray="${f ? '4 4' : ''}"/>`;
      s += `<text x="${pl - 8}" y="${y + 4}" text-anchor="end">${Math.round(nice * f)}</text>`;
    }

    const every = Math.ceil(labels.length / 8);
    labels.forEach((l, i) => {
      const x = pl + step * i + step / 2;
      let y = pt + ih;
      s += `<rect x="${x - bw / 2}" y="${pt}" width="${bw}" height="${ih}" rx="3" style="fill:var(--chip)"/>`;
      series.forEach((se) => {
        const h = (ih * (se.v[i] || 0)) / nice;
        if (h > 0) {
          y -= h;
          s += `<rect x="${x - bw / 2}" y="${y}" width="${bw}" height="${Math.max(1, h - 1)}" rx="3" style="fill:${se.c}"/>`;
        }
      });
      if (i % every === 0 || i === labels.length - 1) {
        s += `<text x="${x}" y="${H - 8}" text-anchor="middle">${esc(fmtDate(l))}</text>`;
      }
      s += `<rect class="hit" data-i="${i}" x="${pl + step * i}" y="${pt}" width="${step}" height="${ih}" fill="transparent"/>`;
    });

    if (line && labels.length > 0) {
      const pts = line.v.map((v, i) => [pl + step * i + step / 2, pt + ih - (ih * v) / nice]);
      let d = `M${pts[0][0]},${pts[0][1]}`;
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        const cx = (x0 + x1) / 2;
        d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
      }
      s += `<path d="${d}" fill="none" style="stroke:${line.c};pointer-events:none" stroke-width="2.5"/>`;
    }

    host.innerHTML = s + '</svg>';
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    host.appendChild(tip);

    host.querySelectorAll('.hit').forEach((r) => {
      r.addEventListener('mousemove', (e) => {
        const i = +r.dataset.i;
        const b = host.getBoundingClientRect();
        tip.innerHTML =
          `<b>${esc(fmtDate(labels[i]))}</b>` +
          series.map((se) => `<div><span><i style="--c:${se.c}"></i>${esc(se.n)}</span><b>${se.v[i]}</b></div>`).join('') +
          (line ? `<div><span><i style="--c:${line.c}"></i>${esc(lineLabel)}</span><b>${line.v[i]}</b></div>` : '');
        tip.hidden = false;
        tip.style.left = Math.min(e.clientX - b.left + 14, b.width - 190) + 'px';
        tip.style.top = Math.max(0, e.clientY - b.top - 45) + 'px';
      });
      r.addEventListener('mouseleave', () => {
        tip.hidden = true;
      });
    });
  }

  function aopForecastChart(host, rows, currency) {
    if (!host) return;
    if (!rows.length) {
      host.innerHTML = `<div class="empty" style="height:220px;display:grid;place-items:center;text-align:center">No partner AOP &amp; revenue data yet. Click “+ Add Partner” or “Link Google Sheet / CSV”.</div>`;
      return;
    }

    const W = host.clientWidth || 560;
    const H = 250;
    const pl = 54, pr = 16, pt = 26, pb = 34;
    const iw = W - pl - pr;
    const ih = H - pt - pb;

    const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan*', 'Feb*', 'Mar*'];
    const mRows = rows.filter((r) => r.billing === 'Monthly paid');
    const yRows = rows.filter((r) => r.billing === 'Yearly paid');

    const mAvg = mRows.reduce((s, r) => s + Number(r.revYtd || 0), 0) / 9;
    const yAvg = yRows.reduce((s, r) => s + Number(r.revYtd || 0), 0) / 9;
    const aopMonthly = rows.reduce((s, r) => s + Number(r.aopFy || 0), 0) / 12;
    const potMonthlyQ4 = (rows.reduce((s, r) => s + Number(r.potential || 0), 0) * 0.5) / 3;
    const curMtdTotal = rows.reduce((s, r) => s + Number(r.revMtd || 0), 0);

    const weights = [0.88, 0.92, 0.96, 0.98, 1.0, 1.04, 1.06, 1.08, 1.08];
    const mSeries = [], ySeries = [], fSeries = [], targetLine = [];

    for (let i = 0; i < 12; i++) {
      targetLine.push(Math.round(aopMonthly * (0.92 + i * 0.015)));
      if (i < 8) {
        mSeries.push(Math.round(mAvg * weights[i]));
        ySeries.push(Math.round(yAvg * weights[i]));
        fSeries.push(0);
      } else if (i === 8) {
        mSeries.push(mRows.reduce((s, r) => s + Number(r.revMtd || 0), 0));
        ySeries.push(yRows.reduce((s, r) => s + Number(r.revMtd || 0), 0));
        fSeries.push(0);
      } else {
        const growth = 1 + (i - 8) * 0.03;
        mSeries.push(0);
        ySeries.push(0);
        fSeries.push(Math.round(curMtdTotal * growth + potMonthlyQ4));
      }
    }

    const totals = months.map((_, i) => mSeries[i] + ySeries[i] + fSeries[i]);
    const maxVal = Math.max(10, ...totals, ...targetLine);
    const niceMax = Math.ceil(maxVal / 50) * 50;
    const step = iw / months.length;
    const bw = Math.min(34, step * 0.58);

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly Revenue and Forecast vs AOP">`;
    [0, 0.5, 1].forEach((f) => {
      const y = pt + ih - ih * f;
      svg += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" style="stroke:var(--line)" stroke-dasharray="${f ? '4 4' : ''}"/>`;
      svg += `<text x="${pl - 8}" y="${y + 4}" text-anchor="end">${esc(fmtMoney(niceMax * f, currency))}</text>`;
    });

    const divX = pl + step * 9;
    svg += `<line x1="${divX}" x2="${divX}" y1="${pt - 8}" y2="${pt + ih}" style="stroke:var(--org)" stroke-dasharray="3 3"/>`;
    svg += `<text x="${divX + 6}" y="${pt - 6}" style="fill:var(--org);font-weight:600;font-size:11px">Forecast →</text>`;

    months.forEach((m, i) => {
      const cx = pl + step * i + step / 2;
      let y = pt + ih;
      svg += `<rect x="${cx - bw / 2}" y="${pt}" width="${bw}" height="${ih}" rx="4" style="fill:var(--chip)"/>`;
      [
        { v: mSeries[i], c: 'var(--grn)' },
        { v: ySeries[i], c: 'var(--act)' },
        { v: fSeries[i], c: 'var(--blu)' }
      ].forEach((sg) => {
        if (sg.v > 0) {
          const h = (ih * sg.v) / niceMax;
          y -= h;
          svg += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${Math.max(1, h - 1)}" rx="3" style="fill:${sg.c};opacity:${i >= 9 ? '0.85' : '1'}"/>`;
        }
      });
      svg += `<text x="${cx}" y="${H - 10}" text-anchor="middle" style="font-size:10px">${esc(m)}</text>`;
      svg += `<rect class="aop-hit" data-i="${i}" x="${pl + step * i}" y="${pt}" width="${step}" height="${ih}" fill="transparent"/>`;
    });

    const pts = targetLine.map((v, i) => [pl + step * i + step / 2, pt + ih - (ih * v) / niceMax]);
    let pathD = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = (x0 + x1) / 2;
      pathD += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
    }
    svg += `<path d="${pathD}" fill="none" style="stroke:var(--red);pointer-events:none" stroke-width="2.5"/>`;
    pts.forEach(([px, py]) => {
      svg += `<circle cx="${px}" cy="${py}" r="3" style="fill:var(--red);pointer-events:none"/>`;
    });
    svg += '</svg>';
    host.innerHTML = svg;

    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    host.appendChild(tip);

    host.querySelectorAll('.aop-hit').forEach((r) => {
      r.addEventListener('mousemove', (e) => {
        const i = +r.dataset.i;
        const b = host.getBoundingClientRect();
        const tot = totals[i];
        tip.innerHTML = `
          <b>${esc(months[i])} ${i >= 9 ? '(Projected)' : '(Actual)'}</b>
          ${i < 9
            ? `<div><span>Monthly paid</span><b>${esc(fmtMoney(mSeries[i], currency))}</b></div>
               <div><span>Yearly paid</span><b>${esc(fmtMoney(ySeries[i], currency))}</b></div>`
            : `<div><span>Forecast</span><b>${esc(fmtMoney(fSeries[i], currency))}</b></div>`}
          <div><span>Total</span><b>${esc(fmtMoney(tot, currency))}</b></div>
          <div><span>AOP Target</span><b>${esc(fmtMoney(targetLine[i], currency))} (${pct(tot, targetLine[i])}%)</b></div>
        `;
        tip.hidden = false;
        tip.style.left = Math.min(e.clientX - b.left + 12, b.width - 210) + 'px';
        tip.style.top = Math.max(0, e.clientY - b.top - 50) + 'px';
      });
      r.addEventListener('mouseleave', () => {
        tip.hidden = true;
      });
    });
  }

  function collectionYtdChart(host, rows, currency) {
    if (!host) return;
    if (!rows.length) {
      host.innerHTML = `<div class="empty">No partners match the selected filter.</div>`;
      return;
    }

    const W = host.clientWidth || 560;
    const H = 250;
    const pl = 54, pr = 16, pt = 20, pb = 36;
    const iw = W - pl - pr, ih = H - pt - pb;

    const maxVal = Math.max(100, ...rows.map((r) => Math.max(Number(r.revYtd || 0), Number(r.colYtd || 0))));
    const niceMax = Math.ceil(maxVal / 100) * 100;
    const step = iw / rows.length;
    const bw = Math.min(38, step * 0.52);

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Partner-wise YTD Collection vs YTD Revenue">`;
    [0, 0.5, 1].forEach((f) => {
      const y = pt + ih - ih * f;
      svg += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" style="stroke:var(--line)" stroke-dasharray="${f ? '4 4' : ''}"/>`;
      svg += `<text x="${pl - 8}" y="${y + 4}" text-anchor="end">${esc(fmtMoney(niceMax * f, currency))}</text>`;
    });

    rows.forEach((r, i) => {
      const cx = pl + step * i + step / 2;
      const colV = Number(r.colYtd || 0);
      const revV = Number(r.revYtd || 0);
      const pendV = Math.max(0, revV - colV);
      const colH = (ih * colV) / niceMax;
      const pendH = (ih * pendV) / niceMax;

      svg += `<rect x="${cx - bw / 2}" y="${pt}" width="${bw}" height="${ih}" rx="4" style="fill:var(--chip)"/>`;
      let y = pt + ih;
      if (colH > 0) {
        y -= colH;
        svg += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${Math.max(1, colH - 1)}" rx="3" style="fill:var(--grn)"/>`;
      }
      if (pendH > 0) {
        y -= pendH;
        svg += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${Math.max(1, pendH)}" rx="3" style="fill:var(--org);opacity:.85"/>`;
      }
      const shortName = r.name.length > 10 ? r.name.slice(0, 9) + '…' : r.name;
      svg += `<text x="${cx}" y="${H - 10}" text-anchor="middle" style="font-size:10px;font-weight:600">${esc(shortName)}</text>`;
      svg += `<rect class="col-hit" data-i="${i}" x="${pl + step * i}" y="${pt}" width="${step}" height="${ih}" fill="transparent"/>`;
    });

    svg += '</svg>';
    host.innerHTML = svg;

    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    host.appendChild(tip);

    host.querySelectorAll('.col-hit').forEach((el) => {
      el.addEventListener('mousemove', (e) => {
        const r = rows[+el.dataset.i];
        const pend = Math.max(0, Number(r.revYtd || 0) - Number(r.colYtd || 0));
        const rate = pct(r.colYtd, r.revYtd);
        const b = host.getBoundingClientRect();
        tip.innerHTML = `
          <b>${esc(r.name)} (${esc(r.billing)})</b>
          <div><span>YTD Billed</span><b>${esc(fmtMoney(r.revYtd, currency))}</b></div>
          <div><span>YTD Collected</span><b style="color:var(--grn)">${esc(fmtMoney(r.colYtd, currency))} (${rate}%)</b></div>
          <div><span>YTD Pending</span><b style="color:var(--org)">${esc(fmtMoney(pend, currency))}</b></div>
        `;
        tip.hidden = false;
        tip.style.left = Math.min(e.clientX - b.left + 12, b.width - 210) + 'px';
        tip.style.top = Math.max(0, e.clientY - b.top - 50) + 'px';
      });
      el.addEventListener('mouseleave', () => {
        tip.hidden = true;
      });
    });
  }

  function bdFunnelChart(host, list, stages, currency) {
    if (!host) return;
    const W = host.clientWidth || 560;
    const H = 245;
    const pl = 54, pr = 16, pt = 16, pb = 36;
    const iw = W - pl - pr, ih = H - pt - pb;

    const gross = stages.map((s) =>
      list.filter((p) => p.stage === s.id).reduce((acc, p) => acc + Number(p.potential || 0), 0)
    );
    const weighted = stages.map((s, i) => Math.round(gross[i] * s.prob));
    const maxVal = Math.max(50, ...gross);
    const niceMax = Math.ceil(maxVal / 100) * 100;
    const step = iw / stages.length;
    const bw = Math.min(44, step * 0.34);

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="BD Pipeline Stage Funnel">`;
    [0, 0.5, 1].forEach((f) => {
      const y = pt + ih - ih * f;
      svg += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" style="stroke:var(--line)" stroke-dasharray="${f ? '4 4' : ''}"/>`;
      svg += `<text x="${pl - 8}" y="${y + 4}" text-anchor="end">${esc(fmtMoney(niceMax * f, currency))}</text>`;
    });

    stages.forEach((st, i) => {
      const cx = pl + step * i + step / 2;
      const gh = (ih * gross[i]) / niceMax;
      const wh = (ih * weighted[i]) / niceMax;
      svg += `<rect x="${cx - bw - 2}" y="${pt + ih - gh}" width="${bw}" height="${Math.max(1, gh)}" rx="4" style="fill:${st.color};opacity:.38"/>`;
      svg += `<rect x="${cx + 2}" y="${pt + ih - wh}" width="${bw}" height="${Math.max(1, wh)}" rx="4" style="fill:${st.color}"/>`;
      const shortLbl = st.id === 'Under discussion' ? 'Discuss' : st.id === 'Commercial stage' ? 'Comm.' : st.id === 'Integration' ? 'Integr.' : st.id;
      svg += `<text x="${cx}" y="${H - 11}" text-anchor="middle" style="font-size:10.5px;font-weight:600">${esc(shortLbl)}</text>`;
      svg += `<rect class="bd-hit" data-i="${i}" x="${pl + step * i}" y="${pt}" width="${step}" height="${ih}" fill="transparent"/>`;
    });

    svg += '</svg>';
    host.innerHTML = svg;

    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    host.appendChild(tip);

    host.querySelectorAll('.bd-hit').forEach((r) => {
      r.addEventListener('mousemove', (e) => {
        const i = +r.dataset.i;
        const st = stages[i];
        const cnt = list.filter((p) => p.stage === st.id).length;
        const b = host.getBoundingClientRect();
        tip.innerHTML = `
          <b>${esc(st.id)} (${cnt} deal${cnt === 1 ? '' : 's'})</b>
          <div><span>Gross Potential</span><b>${esc(fmtMoney(gross[i], currency))}</b></div>
          <div><span>Win Weight (${Math.round(st.prob * 100)}%)</span><b>${esc(fmtMoney(weighted[i], currency))}</b></div>
        `;
        tip.hidden = false;
        tip.style.left = Math.min(e.clientX - b.left + 12, b.width - 200) + 'px';
        tip.style.top = Math.max(0, e.clientY - b.top - 45) + 'px';
      });
      r.addEventListener('mouseleave', () => {
        tip.hidden = true;
      });
    });
  }

  return {
    barChart,
    aopForecastChart,
    collectionYtdChart,
    bdFunnelChart
  };
})();
