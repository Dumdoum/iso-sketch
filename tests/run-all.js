// Iso Sketch: automatic test of every tool, run before each publish.
// Usage: node tests/run-all.js [path/to/index.html]
// Needs playwright-core and a Chromium. Set PW_CORE and CHROME if they are not in the default places.
// Exit code 0 = all checks passed.
const http = require('http'), fs = require('fs'), path = require('path');
const pw = require(process.env.PW_CORE || 'playwright-core');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '..', 'index.html'));
const ROOT = path.dirname(FILE);
const results = [];
const ok = (name, cond, info) => { results.push({ name, pass: !!cond, info }); };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || p === '') p = '/' + path.basename(FILE);
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => typeof items !== 'undefined' && typeof tap === 'function');
    await page.evaluate(() => { localStorage.clear(); });
    await page.reload();
    await page.waitForTimeout(300);

    // helpers: iso grid point (i along x axis, j along y axis, k up) -> screen position, real mouse actions
    const scr = (q) => page.evaluate(q => { const r = cv.getBoundingClientRect(); return { x: r.left + q.x * zm + ox, y: r.top + q.y * zm + oy }; }, q);
    const iso = (i, j, k = 0) => page.evaluate(([i, j, k]) => ({ x: (i - j) * C * S, y: (i + j) * .5 * S - k * S }), [i, j, k]);
    const tool = async (g, t) => { await page.click(`.grp[data-g=${g}]`); await page.click(`[data-t=${t}]`); };
    const tapAt = async (q) => { const s = await scr(q); await page.mouse.click(s.x, s.y); await page.waitForTimeout(30); };
    const drag = async (a, b, hold = 0) => { const s = await scr(a), e = await scr(b); await page.mouse.move(s.x, s.y); await page.mouse.down(); if (hold) await page.waitForTimeout(hold); await page.mouse.move((s.x + e.x) / 2, (s.y + e.y) / 2, { steps: 4 }); await page.mouse.move(e.x, e.y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(30); };
    const mid = (a, b, t = .5) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const count = (t, k) => page.evaluate(([t, k]) => items.filter(i => i.t === t && (!k || i.k === k)).length, [t, k]);
    const setIn = (v) => page.fill('#in', v);
    const choose = (id, v) => page.evaluate(([id, v]) => { const e = $(id); e.value = v; e.dispatchEvent(new Event('change')); }, [id, v]);

    // 1. Pipes by drag: an L with a riser and a branch (makes elbows and a tee)
    await tool('draw', 'pipe');
    const A = await iso(0, 0), B = await iso(10, 0), Cc = await iso(10, 8), D = await iso(10, 8, 6), T = await iso(3, 0), T2 = await iso(3, -6);
    await drag(A, B); await drag(B, Cc); await drag(Cc, D); await drag(T, T2);
    ok('Pipe: 4 pipes drawn by dragging', await count('p') === 4);
    const ct = await page.evaluate(() => [corners().length, tees().length]);
    ok('Automatic elbows and tee', ct[0] >= 2 && ct[1] === 1, ct);

    // 2. Angled pipe
    await tool('draw', 'pipe');
    await page.selectOption('#pmode', '45');
    ok('Step 3: angled pipe is an option of Pipe', await page.evaluate(() => tool === 'pipe45' && $('plane').style.display === 'block' && $('joint').style.display === 'block'));
    await drag(await iso(0, 4), await iso(4, 4));
    await page.selectOption('#pmode', '0');
    ok('Angled pipe', await page.evaluate(() => items.some(i => i.t === 'p' && i.c)));

    // 3. Every valve kind
    await tool('sym', 'valve');
    const kinds = await page.evaluate(() => [...$('kind').options].map(o => o.value).filter(k => k !== 'psv' && k !== 'angle'));
    const v0 = await count('v');
    for (let n = 0; n < kinds.length; n++) {
      await choose('kind', kinds[n]);
      await tapAt(mid(A, B, .08 + n * .055));
    }
    ok('Valves: every kind placed (' + kinds.length + ')', await count('v') - v0 === kinds.length);
    ok('Valve tags numbered automatically', await page.evaluate(() => items.filter(i => i.t === 'v' && /^V-\d+/.test(i.s)).length) >= kinds.length);
    await choose('kind', 'psv'); await tapAt(B);
    ok('Angle valve / PSV on a corner', await page.evaluate(() => items.some(i => i.t === 'v' && i.a2 !== undefined)));

    // 4. Every symbol
    await tool('sym', 'sym');
    const syms = await page.evaluate(() => [...$('sym').options].map(o => o.value));
    const s0 = await count('s');
    for (let n = 0; n < syms.length; n++) {
      await choose('sym', syms[n]);
      await setIn(syms[n] === 'el' ? '100.5' : '');
      await tapAt(mid(Cc, D, .05 + .9 * n / syms.length));
    }
    ok('Symbols: every symbol placed (' + syms.length + ')', await count('s') - s0 === syms.length);
    ok('EL formatted as EL +100.500', await page.evaluate(() => items.some(i => i.k === 'el' && i.s === 'EL +100.500')));

    // 5. Branch from a weldolet outlet
    await choose('sym', 'wold'); await setIn('');
    await tapAt(mid(T, T2, .5));
    const tip = await page.evaluate(() => { const t = tipOf(items[items.length - 1]); return { x: t.x, y: t.y }; });
    await tool('draw', 'pipe');
    const np = await count('p');
    await drag(tip, { x: tip.x, y: tip.y - 3 * 24 });
    ok('Pipe starts on the weldolet outlet', await page.evaluate(([t, n]) => items.filter(i => i.t === 'p').length === n + 1 && items.some(i => i.t === 'p' && Math.hypot(i.a.x - t.x, i.a.y - t.y) < .5), [tip, np]));

    // 6. Fittings
    await tool('sym', 'fit');
    await choose('fit', 'red'); await setIn('2x4'); await tapAt(mid(B, Cc, .3));
    await choose('fit', 'ecc'); await setIn('3x4'); await tapAt(mid(B, Cc, .6));
    await choose('fit', 'rtee'); await setIn('4x2'); await tapAt(T);
    ok('Fittings: reducer, eccentric reducer, reducing tee', await count('f', 'red') === 1 && await count('f', 'ecc') === 1 && await count('f', 'rtee') === 1);

    // 7. Instrument, tag, dimension
    await tool('sym', 'instr'); await setIn('PT-101'); await tapAt(mid(B, Cc, .85));
    ok('Instrument', await count('i') === 1);
    await tool('dim', 'tag'); await setIn('LINE 4"-P-001'); await tapAt({ x: A.x - 40, y: A.y - 60 });
    ok('Free tag', await count('g') === 1);
    await tool('dim', 'dim'); await setIn('1250');
    const w = await page.evaluate(() => wpts().slice(0, 2));
    await tapAt(A); await tapAt(B); await tapAt({ x: (A.x + B.x) / 2 - 50, y: (A.y + B.y) / 2 + 100 });
    ok('Dimension', await count('d') === 1);

    // 8. Weld numbers and weld type
    await tool('dim', 'tag');
    await page.click('#wnb');
    const nW = await page.evaluate(() => weldList().length);
    ok('Weld numbers shown', await page.evaluate(() => WN && placed.some(r => r.o && r.o.wk !== undefined)), nW + ' welds');
    await tool('draw', 'weld');
    await page.selectOption('#wtype', 'sw');
    const wd = await page.evaluate(() => corners()[0].w[0]);
    await tapAt(wd);
    ok('Weld type changes one weld', await page.evaluate(k => jt[k] === 'sw', wd.k));

    // 9. Move text: press and hold in any tool, then undo
    await tool('draw', 'pipe');
    const lb = await page.evaluate(() => { const r = placed.find(r => r.lb && r.o && r.o.t === 'v'); return { x: r.x, y: r.y }; });
    const nPipes = await count('p');
    await drag(lb, { x: lb.x + 40, y: lb.y }, 550);
    ok('Hold and drag moves a text (no pipe drawn)', await page.evaluate(n => items.filter(i => i.t === 'p').length === n && items.some(i => i.t === 'v' && i.lo), nPipes));
    await page.click('#undo');
    ok('Undo puts the text back', await page.evaluate(() => !items.some(i => i.t === 'v' && i.lo)));

    await page.evaluate(() => { if (WN) $('wnb').click(); });
    // 10. Select tool: tap selects, options apply at once, flip, duplicate, delete, hold to move, double-tap text
    await tool('draw', 'select');
    const vv = await page.evaluate(() => { const v = items.find(i => i.t === 'v' && i.a2 === undefined && i.k === 'gate'); return { x: v.x, y: v.y }; });
    await tapAt(vv);
    ok('Select: tap selects a valve and shows its options', await page.evaluate(() => sel && sel.t === 'v' && $('pick').style.display === 'flex' && $('conn').style.display === 'block' && $('del').style.display === 'block'));
    await setIn('XV-900'); await page.press('#in', 'Enter');
    ok('Select: valve tag changed', await page.evaluate(() => sel && sel.s === 'XV-900'));
    await choose('kind', 'ball');
    ok('Select: valve type changes at once', await page.evaluate(() => sel && sel.k === 'ball'));
    await page.click('#flip');
    ok('Select: Flip', await page.evaluate(() => sel && sel.fl === true));
    const nv = await count('v');
    await page.click('#dup');
    ok('Select: Duplicate', await count('v') === nv + 1);
    await page.click('#del');
    ok('Select: Delete', await count('v') === nv);
    await page.click('#undo'); await page.click('#undo');
    // hold a valve and slide it along its pipe
    await tool('draw', 'select');
    const v2 = await page.evaluate(() => { const v = items.find(i => i.s === 'XV-900'); return { x: v.x, y: v.y, a: v.a }; });
    await drag(v2, { x: v2.x + 30 * Math.cos(v2.a), y: v2.y + 30 * Math.sin(v2.a) + 3 }, 550);
    ok('Select: hold and drag slides a valve along its pipe', await page.evaluate(o => { const v = items.find(i => i.s === 'XV-900'); return Math.hypot(v.x - o.x, v.y - o.y) > 20 && items.some(p => p.t === 'p' && dseg(v, p.a, p.b).d < 1); }, v2));
    // hold a dimension and move it
    await page.evaluate(() => draw()); await page.waitForTimeout(150);
    const dd = await page.evaluate(() => { const d = items.find(i => i.t === 'd'); for (let t = .05; t < .95; t += .02) { const p = { x: d.a.x + d.o.x + (d.b.x - d.a.x) * t, y: d.a.y + d.o.y + (d.b.y - d.a.y) * t }; if (!lblAt(p, 10 / zm) && pickAt(p) === d) return { p, o: { ...d.o } }; } return { p: pos(d), o: { ...d.o } }; });
    await drag(dd.p, { x: dd.p.x, y: dd.p.y + 30 }, 550);
    ok('Select: hold and drag moves a dimension line', await page.evaluate(o => { const d = items.find(i => i.t === 'd'); return Math.hypot(d.o.x - o.x, d.o.y - o.y) > 5; }, dd.o));
    // double-tap a moved text puts it back
    const tl = await page.evaluate(() => { const r = placed.find(r => r.lb && r.o && r.o.s === 'XV-900'); return { x: r.x, y: r.y }; });
    await drag(tl, { x: tl.x + 40, y: tl.y }, 550);
    const moved = await page.evaluate(() => !!items.find(i => i.s === 'XV-900').lo);
    const tl2 = await page.evaluate(() => { const r = placed.find(r => r.lb && r.o && r.o.s === 'XV-900'); return { x: r.x, y: r.y }; });
    const s2 = await scr(tl2); await page.mouse.click(s2.x, s2.y); await page.waitForTimeout(80); await page.mouse.click(s2.x, s2.y); await page.waitForTimeout(50);
    ok('Select: double-tap puts a moved text back', moved && await page.evaluate(() => !items.find(i => i.s === 'XV-900').lo));
    ok('Move text, Move dim and Edit buttons removed', await page.evaluate(() => !document.querySelector('[data-t=mtxt],[data-t=move],[data-t=edit]')));

    // 10b. Step 2: stretch a pipe by its end, the rest follows; dimensions tied to their points
    await tool('draw', 'select');
    { const q = await page.evaluate(([A, B]) => { draw(); for (let t = .97; t > .5; t -= .01) { const q = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t }; const k = pickAt(q); if (!lblAt(q, 8 / zm) && k && k.t === 'p') return q; } return null; }, [A, B]); await tapAt(q || mid(A, B, .93)); }
    const pre = await page.evaluate(([A, B, Cc, D]) => { const P = items.find(i => i.t === 'p' && !i.c && Math.hypot(i.a.x - A.x, i.a.y - A.y) < 1 && Math.hypot(i.b.x - B.x, i.b.y - B.y) < 1); const R = items.find(i => i.t === 'p' && Math.hypot(i.a.x - Cc.x, i.a.y - Cc.y) < 1); const d = items.find(i => i.t === 'd'); const sv = items.find(i => i.t === 's' && onSeg(i, R)); return { sel: sel === P, R: [R.a, R.b], d: [d.a, d.b], sv: { x: sv.x, y: sv.y }, nA: items.filter(i => i.t === 'v' && i.a2 === undefined && onSeg(i, P)).map(v => [v.x, v.y]) }; }, [A, B, Cc, D]);
    ok('Step 2: tap selects the pipe', pre.sel);
    const B2 = await iso(12, 0);
    await drag(B, B2);
    const post = await page.evaluate(([A, B2, Cc, D]) => { const P = items.find(i => i.t === 'p' && Math.hypot(i.a.x - A.x, i.a.y - A.y) < 1 && !i.c && Math.abs((i.b.y - i.a.y) / (i.b.x - i.a.x) - .5774) < .01); const R = items.find(i => i.t === 'p' && i.a.x === i.b.x && Math.abs(i.b.y - i.a.y) > 100); const d = items.find(i => i.t === 'd'); return { b: P && P.b, R: R && [R.a, R.b], d: [d.a, d.b], vs: items.filter(i => i.t === 'v' && i.a2 === undefined && P && onSeg(i, P)).map(v => [v.x, v.y]) }; }, [A, B2, Cc, D]);
    const dx = B2.x - B.x, dy = B2.y - B.y;
    ok('Step 2: pipe end stretched by 2 grid steps', post.b && Math.hypot(post.b.x - B2.x, post.b.y - B2.y) < 1, post.b);
    ok('Step 2: connected pipes follow', post.R && Math.hypot(post.R[0].x - pre.R[0].x - dx, post.R[0].y - pre.R[0].y - dy) < 1, post.R);
    ok('Step 2: items on the stretched pipe stay in place', JSON.stringify(post.vs.sort()) === JSON.stringify(pre.nA.sort()));
    ok('Step 2: dimension end tied to the moved end follows', Math.hypot(post.d[1].x - pre.d[1].x - dx, post.d[1].y - pre.d[1].y - dy) < 1 || Math.hypot(post.d[0].x - pre.d[0].x - dx, post.d[0].y - pre.d[0].y - dy) < 1, post.d);
    await page.click('#undo');
    ok('Step 2: undo restores the pipe length', await page.evaluate(B => items.some(i => i.t === 'p' && Math.hypot(i.b.x - B.x, i.b.y - B.y) < 1), B));

    // 11. Erase with attached items, undo, redo
    await tool('draw', 'erase');
    const before = await page.evaluate(() => items.length);
    await tapAt(mid(T, T2, .8));
    const after = await page.evaluate(() => items.length);
    ok('Erase a pipe with its attached items', after < before - 1, before + ' -> ' + after + ' ' + await page.evaluate(()=>JSON.stringify(JSON.parse(hist[hist.length-1])[0].filter(a=>!items.some(b=>JSON.stringify(b)===JSON.stringify(a))).map(i=>i.t+(i.k||'')))));
    await page.click('#undo');
    ok('Undo brings them back', await page.evaluate(n => items.length === n, before));
    await page.click('#redo');
    ok('Redo erases again', await page.evaluate(n => items.length === n, after));
    await page.click('#undo');

    // Step 4: no text on top of another text (alert dot when it cannot be avoided)
    const ov = await page.evaluate(() => { draw(); const L = placed.filter(r => r.lb); let pairs = 0, unflagged = 0; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (Math.abs(a.x - b.x) < a.w + b.w - .5 && Math.abs(a.y - b.y) < a.h + b.h - .5) { pairs++; if (!WARN.some(q => [a, b].some(r => Math.abs(q.x - (r.x + r.w)) < 1 && Math.abs(q.y - (r.y - r.h)) < 1))) unflagged++; } } return { labels: L.length, pairs, unflagged, warn: WARN.length }; });
    ok('Step 4: texts never overlap without an alert dot', ov.unflagged === 0, ov);
    console.log('  info: labels ' + ov.labels + ', overlapping pairs ' + ov.pairs + ', alert dots ' + ov.warn);

    {
      // a realistic crowded line in a new sketch: 6 valves with tags, supports, olet, reducer, dims, weld numbers
      const r = await page.evaluate(() => { const keep = JSON.stringify(items); items = []; const X = [C * S, .5 * S], P = (i, j, k) => ({ x: (i - j) * C * S, y: (i + j) * .5 * S - k * S }), a = Math.atan2(X[1], X[0]);
        items.push({ t: 'p', a: P(0, 0, 0), b: P(12, 0, 0) }, { t: 'p', a: P(12, 0, 0), b: P(12, 0, 5) }, { t: 'p', a: P(12, 0, 5), b: P(12, 8, 5) }, { t: 'p', a: P(6, 0, 0), b: P(6, 5, 0) });
        [1.5, 3, 4.2, 8, 9.5, 11].forEach((i, n) => items.push({ t: 'v', k: 'gate', n: 'bw', x: P(i, 0, 0).x, y: P(i, 0, 0).y, a, s: 'V-' + (101 + n) }));
        [2.2, 7].forEach(i => items.push({ t: 's', k: 'rest', x: P(i, 0, 0).x, y: P(i, 0, 0).y, a, s: 'PS-' + i }));
        items.push({ t: 'f', k: 'red', x: P(12, 4, 5).x, y: P(12, 4, 5).y, a: Math.atan2(.5, -C), s: '4X2', n: 'bw' }, { t: 's', k: 'wold', x: P(12, 6, 5).x, y: P(12, 6, 5).y, a: Math.atan2(.5, -C), s: '1" WOL' }, { t: 'i', x: P(12, 0, 2.5).x, y: P(12, 0, 2.5).y, s: 'PT-101' });
        items.push({ t: 'd', a: P(0, 0, 0), b: P(6, 0, 0), o: { x: -.5 * 40, y: C * 40 }, s: '1500' }, { t: 'd', a: P(6, 0, 0), b: P(12, 0, 0), o: { x: -.5 * 40, y: C * 40 }, s: '1500' });
        WN = true; fillWn(); draw(); const L = placed.filter(r => r.lb); let pairs = 0; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const A = L[i], B = L[j]; if (Math.abs(A.x - B.x) < A.w + B.w - .5 && Math.abs(A.y - B.y) < A.h + B.h - .5) pairs++; } const bad=[];for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const A = L[i], B = L[j]; if (Math.abs(A.x - B.x) < A.w + B.w - .5 && Math.abs(A.y - B.y) < A.h + B.h - .5) bad.push([A.o&&(A.o.s||A.o.wk||A.o.t),B.o&&(B.o.s||B.o.wk||B.o.t)]); } const res = { labels: L.length, pairs, warn: WARN.length, bad }; items = JSON.parse(keep); fillWn(); draw(); return res; });
      ok('Step 4: realistic crowded line has no overlapping texts', r.pairs === 0, r);
      console.log('  info: crowded line: ' + JSON.stringify(r));
    }

    // 12. Saved data: version number, survives a reload
    const dv = await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('isoS:' + skId)); return [d.dv, DATA_V, d.items.length, items.length]; });
    ok('Saved data has the version number', dv[0] === dv[1], dv);
    await page.reload(); await page.waitForTimeout(400);
    ok('Drawing is still there after reload', await page.evaluate(n => items.length === n, dv[3]));

    // Step 6: full title block (project, unit, P&ID, pressures, insulation, paint, checked by, revisions)
    await page.click('.grp[data-g=file]'); await page.click('#files'); await page.waitForTimeout(100);
    for (const [id, v] of [['m_proj', 'NEW BOILER HOUSE'], ['m_unit', 'U-200'], ['m_pid', 'P&ID-200-001'], ['m_line', '4"-P-2001-A1'], ['m_dp', '16 barg'], ['m_tp', '24 barg'], ['m_ins', '50 mm HC'], ['m_paint', 'A2'], ['m_by', 'DM'], ['m_chk', 'MK']]) await page.fill('#' + id, v);
    await page.click('#radd'); await page.click('#radd');
    await page.fill('#revs .rv:nth-child(2) .rx', 'Field changes');
    const mt = await page.evaluate(() => ({ m: meta, saved: JSON.parse(localStorage.getItem('isoS:' + skId)).m }));
    ok('Step 6: title block fields saved', mt.saved.proj === 'NEW BOILER HOUSE' && mt.saved.chk === 'MK' && mt.saved.dp === '16 barg' && mt.saved.ins === '50 mm HC', mt.saved);
    ok('Step 6: revision history (2 revisions, current rev follows)', mt.saved.revs && mt.saved.revs.length === 2 && mt.saved.revs[1].desc === 'Field changes' && mt.saved.rev === mt.saved.revs[1].rev, mt.saved.revs);
    await page.click('#fcl');
    fs.writeFileSync(path.join(require('os').tmpdir(), 'iso-page1.png'), Buffer.from((await page.evaluate(() => renderPage(skData(idx.find(s => s.id === skId)), 'Sketch 1', 1, 2).toDataURL('image/png'))).split(',')[1], 'base64'));

    // 13. PDF, image, backup (downloads)
    const dl = async (fn) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.evaluate(fn)]); const p = await d.path(); return { name: d.suggestedFilename(), head: fs.readFileSync(p).slice(0, 8).toString('latin1'), size: fs.statSync(p).size }; };
    const pdf = await dl(() => exportPdf());
    ok('PDF export', pdf.head.startsWith('%PDF') && pdf.size > 20000, pdf.name + ' ' + pdf.size + ' bytes');
    const img = await dl(() => $('save').click());
    ok('Save image (PNG)', img.head.slice(1, 4) === 'PNG', img.name);
    const bk = await dl(() => $('bexp').click());
    ok('Backup file (.json)', bk.name.endsWith('.json'), bk.name);

    // Step 5: symbol palette with pictures, Recent row, remembered valve settings
    await tool('sym', 'valve');
    await page.click('#pick');
    const pal = await page.evaluate(() => ({ open: !$('pal').hidden, tiles: document.querySelectorAll('#palb .palg button').length, imgs: [...document.querySelectorAll('#palb img')].filter(i => i.src.startsWith('data:image/png')).length, recent: [...document.querySelectorAll('#palb .pals')].some(h => h.textContent === 'Recent') }));
    ok('Step 5: valve palette opens with pictures', pal.open && pal.tiles >= 16 && pal.imgs === pal.tiles, pal);
    ok('Step 5: Recent row shows the last symbols used', pal.recent);
    await page.click('#palb .palg:last-child button:nth-child(3)');
    ok('Step 5: tapping a picture picks that valve', await page.evaluate(() => $('pal').hidden && $('kind').value === [...$('kind').options][2].value && $('picktx').textContent.length > 0));
    await page.selectOption('#conn', 'fl'); await page.selectOption('#act', 'hand');
    await tool('sym', 'sym'); await page.click('#pick');
    ok('Step 5: symbol palette has every symbol with a picture', await page.evaluate(() => document.querySelectorAll('#palb .palg button').length >= $('sym').options.length));
    await page.click('#palx');
    await page.reload(); await page.waitForTimeout(300);
    await tool('sym', 'valve');
    ok('Step 5: last valve settings remembered after reload', await page.evaluate(() => $('conn').value === 'fl' && $('act').value === 'hand' && $('kind').value === [...$('kind').options][2].value));
    await page.selectOption('#conn', 'bw'); await page.selectOption('#act', '');

    // Step 3: simpler toolbar
    ok('Step 3: no Angled pipe, Joint or Clear in the top bar', await page.evaluate(() => !document.querySelector('.top [data-t=pipe45], .top #joint, .top #clear') && !!document.querySelector('#fp #clear')));
    {
      const c2 = await browser.newContext({ viewport: { width: 800, height: 1200 }, hasTouch: true, isMobile: true });
      const p2 = await c2.newPage(); await p2.goto(url); await p2.waitForTimeout(300);
      ok('Step 3: Pan button hidden on touch screens', await p2.evaluate(() => getComputedStyle(document.querySelector('[data-t=pan]')).display === 'none'));
      await c2.close();
    }
    ok('Step 3: Pan button shown on PC', await page.evaluate(() => getComputedStyle(document.querySelector('[data-t=pan]')).display !== 'none' || document.querySelector('.g[data-g=view]').hidden));

    // 14. Phone layout: nothing off screen, groups collapse
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200);
    const lay = await page.evaluate(() => ({ top: document.querySelector('.top').getBoundingClientRect().height, docW: document.documentElement.scrollWidth, groups: [...document.querySelectorAll('.g')].filter(g => getComputedStyle(g).display !== 'none').length, wrap: $('wrap').getBoundingClientRect().height }));
    ok('Phone: one tool group shown, no sideways scroll, drawing area > 450 px', lay.groups === 1 && lay.docW <= 390 && lay.wrap > 450, lay);
  } catch (e) {
    ok('Test run finished without crashing', false, String(e && e.stack || e));
  } finally {
    ok('No JavaScript errors in the page', errs.length === 0, errs.slice(0, 5));
    await browser.close(); server.close();
  }
  let fail = 0;
  for (const r of results) { if (!r.pass) fail++; console.log((r.pass ? 'PASS ' : 'FAIL ') + r.name + (r.info !== undefined && !r.pass ? '  ' + JSON.stringify(r.info) : '')); }
  console.log(`\n${results.length - fail} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
