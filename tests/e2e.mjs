// «Крок за кроком» — наскрізні тести у справжньому (headless) Chrome.
// Без залежностей: потрібні лише Node 22+ і встановлений Chrome/Chromium.
//   node tests/e2e.mjs                 (Chrome шукається автоматично)
//   CHROME_PATH=/usr/bin/google-chrome node tests/e2e.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);
const CHROME = CANDIDATES.find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome не знайдено. Вкажи CHROME_PATH.'); process.exit(2); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png' };

// ---------- static server ----------
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------- Chrome ----------
const DBG = 9300 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'atlet73-e2e-'));
const args = ['--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=420,900', 'about:blank'];
if (process.platform === 'linux') args.unshift('--no-sandbox', '--disable-dev-shm-usage');
const chrome = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stdout.on('data', () => {}); chrome.stderr.on('data', () => {});
let target;
for (let i = 0; i < 120 && !target; i++) {
  await sleep(250);
  try { target = (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find(t => t.type === 'page'); } catch {}
}
if (!target) { console.error('Не вдалося підключитись до Chrome'); chrome.kill(); process.exit(2); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
};
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails));
  return r.result.result.value;
};
const nav = async () => { await send('Page.navigate', { url: BASE }); await sleep(1200); };
await send('Runtime.enable'); await send('Page.enable');

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); } };
const section = t => console.log('\n' + t);
// чистий старт з новим станом
const fresh = `window.confirm = () => true; localStorage.clear(); state = defaultState(); state.seenVersion = APP_VERSION; state.lastOpenDate = todayStr(); state.blockStart = shiftDateStr(todayStr(), -8); saveState(); closeGuide(); switchTab('workout');`;
const tickAll = day => `{ const s = ensureSession('${day}'); WORKOUTS['${day}'].exercises.forEach(ex => s.ex[ex.id].forEach((st, i) => { if (!st.done) toggleSetDone(ex.id, i); })); }`;
const setRpe = v => `{ const el = document.getElementById('wk-rpe'); el.value = ${v}; onRpeInput(el); }`;

try {
  await nav();
  const Y = await js(`return shiftDateStr(todayStr(), -1)`);

  // =====================================================================
  section('1. Міграція даних старої версії');
  await js(`
    const old = {
      xp: 420, streak: 3, lastActiveDate: '${Y}', blockId: 0, season: 'winter', nextDay: 'LA', selectedDay: 'UA',
      variantChoice: {}, overloadFlags: { 'ua1_home_v0': true },
      goals: { kcal: 2550, p: 140, f: 50, c: 385, startWeight: 68, targetWeight: 73 },
      activeSession: { UA: { ex: { ua1: [{ w: 0, r: 12, done: true }] } }, 'REST_2025-01-01': { r1: true } },
      lastPerformed: {},
      history: [
        { date: '${Y}', day: 'LB', short: 'Низ B', setsDone: 18, rpe: 8.5, sleep: 5.5, note: '<b>x</b> & y', exSummary: ['a<b>'] },
        { date: shiftDateStr('${Y}', -2), day: 'UB', short: 'Верх B', setsDone: 16, rpe: 8, sleep: 6 },
        { date: shiftDateStr('${Y}', -10), day: 'LB', short: 'Низ B', setsDone: 16, rpe: 8, sleep: 7 }
      ],
      nutrition: { '${Y}': { meals: [{ name: 'Рис <script>', kcal: 500, p: 30, f: 6, c: 80 }], water: 1, gi: 'ok' } },
      customMeals: [{ name: 'Моя <i>страва</i>', kcal: 300, p: 20, f: 12, c: 30 }],
      weights: [{ date: '2026-12-01', weight: 68.0 }], prs: [], prUpdates: 0, restDaysDone: []
    };
    localStorage.clear(); localStorage.setItem('atlet73_state_pro_v5', JSON.stringify(old));`);
  await nav();
  let s = await js(`return { season: state.season, flags: Object.keys(state.overloadFlags).length, schema: state.schema, xp: state.xp,
    rest: Object.keys(state.activeSession), prs: state.prs.length, guide: document.getElementById('guide-modal').classList.contains('open'),
    blockStart: state.blockStart, cycles: state.cyclesDone, sleepY: state.sleepLog['${Y}'], kcal: state.goals.kcal, carb: state.goals.c }`);
  check('season winter → home', s.season === 'home');
  check('хибні прапорці прогресії скинуто', s.flags === 0);
  check('schema = 13, XP збережено, ціль 2550 → 2500', s.schema === 13 && s.xp === 420 && s.kcal === 2500 && s.carb === 373, JSON.stringify(s));
  check('старі чек-листи відновлення прибрано', !s.rest.includes('REST_2025-01-01'));
  check('PR відновлено, гід відкрито', s.prs === 5 && s.guide);
  check('blockStart = дата першого тренування', s.blockStart === await js(`return shiftDateStr('${Y}', -10)`), s.blockStart);
  check('cyclesDone порахано з історії (2 × Низ B)', s.cycles === 2, s.cycles);
  check('сон перенесено з історії', s.sleepY === 5.5);

  section('2. Вкладки рендеряться, текст користувача екранується');
  for (const t of ['nutrition', 'progress', 'profile', 'workout']) await js(`switchTab('${t}')`);
  await js(`nutrDate = '${Y}'; switchTab('nutrition'); selectedMealCat='⭐ Мої'; renderNutrition();`);
  s = await js(`return { tags: document.querySelectorAll('#today-meals-list script, #meal-templates i').length, lit: document.getElementById('today-meals-list').textContent.includes('Рис <script>') }`);
  check('немає вставлених тегів, назва показана як текст', s.tags === 0 && s.lit);
  await js(`switchTab('progress')`);
  check('нотатка в історії як текст', await js(`return document.getElementById('workout-history-list').textContent.includes('<b>x</b> & y')`));

  // =====================================================================
  section('3. Тренування: XP, прогресія, автопідстановка');
  await js(fresh + `selectDay('UA');`);
  s = await js(`
    const sess = ensureSession('UA'); const ex = WORKOUTS.UA.exercises[0]; const v = getActiveVariant(ex);
    const x0 = state.xp; toggleSetDone(ex.id, 0); toggleSetDone(ex.id, 0); toggleSetDone(ex.id, 0);
    return { xp: state.xp - x0, timer: timerState.active && timerState.mode, reps: sess.ex[ex.id][0].r, target: v.targetReps, started: sess.startedOn === todayStr() };`);
  check('повторне натискання підходу — XP один раз', s.xp === 10, s.xp);
  check('таймер відпочинку стартує сам', s.timer === 'REST');
  check('дефолт = низ діапазону; дата старту сесії записана', s.reps === parseInt(s.target) && s.started);
  check('без RPE завершити не можна', await js(`const h = state.history.length; finishWorkout(); return state.history.length === h;`));
  s = await js(`${tickAll('UA')} ${setRpe(8.5)} finishWorkout();
    return { flags: Object.values(state.overloadFlags).filter(Boolean).length, next: state.nextDay, sel: state.selectedDay, last: Object.keys(state.lastSets).length, gone: !state.activeSession.UA };`);
  check('дефолтні значення НЕ вмикають прогресію', s.flags === 0);
  check('цикл → LA, сети збережено, сесію очищено', s.next === 'LA' && s.sel === 'LA' && s.last === 5 && s.gone);
  s = await js(`
    const ex = WORKOUTS.UA.exercises[2]; const k = varKey(ex, getActiveVariant(ex));
    state.lastSets[k] = [{ w: 20, r: 11 }, { w: 20, r: 11 }, { w: 20, r: 10 }, { w: 20, r: 10 }];
    delete state.activeSession.UA; return ensureSession('UA').ex[ex.id].map(x => x.w + 'x' + x.r).join(',');`);
  check('вага з минулого разу, повтори = минулий раз +1 (стеля 12)', s === '20x12,20x12,20x11,20x11', s);
  s = await js(`selectDay('UA'); const sess = ensureSession('UA');
    WORKOUTS.UA.exercises.forEach(ex => { const hi = parseRepRange(getActiveVariant(ex).targetReps).hi; sess.ex[ex.id].forEach((st, i) => { st.r = hi; if (!st.done) toggleSetDone(ex.id, i); }); });
    ${setRpe(8)} finishWorkout();
    return { ready: state.history[0].progressionReady.length, ranged: WORKOUTS.UA.exercises.filter(ex => !parseRepRange(getActiveVariant(ex).targetReps).fixed).length };`);
  check('верх діапазону → прогресія (діапазонні + фіксована 2-й раз)', s.ready === s.ranged + 1, JSON.stringify(s));

  section('4. Захист від втрати даних');
  s = await js(`let asked = 0; window.confirm = () => { asked++; return false; }; selectDay('LA'); ensureSession('LA'); toggleSetDone('la1', 0); stopTimer();
    const before = state.season; setLocationMode(before === 'home' ? 'street' : 'home'); return { asked, n: countDoneSets(), changed: state.season !== before };`);
  check('Низ A: зміна місця не питає і не скидає (вправи ті самі)', s.asked === 0 && s.n === 1 && s.changed, JSON.stringify(s));
  s = await js(`state.season = 'home'; selectDay('UA'); ensureSession('UA'); toggleSetDone('ua1', 0); toggleSetDone('ua3', 0); stopTimer();
    window.confirm = () => false; setLocationMode('street'); const a = { season: state.season, n: countDoneSets('UA') };
    window.confirm = () => true; setLocationMode('street');
    return { ...a, season2: state.season, ua1: state.activeSession.UA.ex.ua1.filter(x => x.done).length, ua3: state.activeSession.UA.ex.ua3.filter(x => x.done).length }`);
  check('Верх A: скасував — нічого не змінилось', s.season === 'home' && s.n === 2, JSON.stringify(s));
  check('підтвердив — скинуто лише тягу (стала підтягуваннями), тяга гантелей лишилась', s.season2 === 'street' && s.ua1 === 0 && s.ua3 === 1, JSON.stringify(s));

  // =====================================================================
  section('5. Тиждень блоку і перехід на наступний');
  await js(fresh);
  s = await js(`state.blockStart = shiftDateStr(todayStr(), -9); renderWorkout();
    return { w: blockWeek(), lbl: document.querySelector('.block-btn.active .wk').textContent, banner: document.getElementById('plan-banners').textContent.includes('пройдено') };`);
  check('тиждень рахується (9 днів → тиждень 2/3)', s.w === 2 && s.lbl.includes('2/3') && !s.banner, JSON.stringify(s));
  s = await js(`state.blockStart = shiftDateStr(todayStr(), -9); window.confirm = () => true; selectBlock(1); selectBlock(2);
    return { b: state.blockId, lock: document.querySelectorAll('.block-btn.locked').length, toast: document.getElementById('toast')?.textContent || '' }`);
  check('етап не відпрацьовано — інші етапи закриті 🔒', s.b === 0 && s.lock === 2, JSON.stringify(s));
  s = await js(`state.blockStart = shiftDateStr(todayStr(), -22); renderWorkout(); return { banner: document.getElementById('plan-banners').textContent.includes('пройдено'), done: blockDone() }`);
  check('3 тижні минуло, але тренувань мало — етап ще закритий', !s.banner && !s.done, JSON.stringify(s));
  s = await js(`for (let i = 0; i < 8; i++) state.history.unshift({ date: shiftDateStr(todayStr(), -20 + i * 2), day: CYCLE_ORDER[i % 4], short: 'x', setsDone: 10, rpe: 8 });
    renderWorkout(); return { banner: document.getElementById('plan-banners').textContent.includes('Блок 1 пройдено'), lock: document.querySelectorAll('.block-btn.locked').length, lbl: document.querySelector('.block-btn.active .wk').textContent }`);
  check('3 тижні + 8 тренувань → плашка «перейти», Блок 2 відкрито', s.banner && s.lock === 1 && s.lbl.includes('8/8'), JSON.stringify(s));
  s = await js(`extendBlock(); const w = blockWeek(); goNextBlock(); const b = state.blockId; state.blockStart = shiftDateStr(todayStr(), -22); return { w, b }`);
  check('«Ще тиждень» зсуває старт і знову закриває перехід', s.w === 3 && s.b === 0, JSON.stringify(s));
  s = await js(`selectBlock(2); const b2 = state.blockId; selectBlock(1); return { b2, b: state.blockId, start: state.blockStart === todayStr(), week: blockWeek() }`);
  check('через етап перескочити не можна; наступний — можна (Блок 2, тиждень 1)', s.b2 === 0 && s.b === 1 && s.start && s.week === 1, JSON.stringify(s));
  s = await js(`state.blockId = 2; state.blockStart = shiftDateStr(todayStr(), -30); goNextBlock(); return state.blockId`);
  check('після Блоку 3 → знову Блок 1 (новий мезоцикл)', s === 0);

  section('6. Розвантажувальний цикл (кожен 4-й)');
  await js(fresh);
  s = await js(`state.cyclesDone = 2; return isDeload()`);
  check('цикл 3 — звичайний', s === false);
  s = await js(`state.cyclesDone = 3; clearWorkoutSessions(); selectDay('UA'); const sess = ensureSession('UA');
    return { d: isDeload(), sets: WORKOUTS.UA.exercises.map(ex => sess.ex[ex.id].length).join(','), banner: document.getElementById('plan-banners').textContent.includes('Розвантажувальний') }`);
  check('цикл 4 — deload: 4→3, 3→2 підходів + плашка', s.d && s.sets === '3,3,3,3,2' && s.banner, JSON.stringify(s));
  s = await js(`selectDay('LB'); const sess = ensureSession('LB'); return sess.ex.lb1.length`);
  check('5 підходів → 4 (−30%)', s === 4);
  s = await js(`selectDay('UA'); const ex = WORKOUTS.UA.exercises[0]; const k = varKey(ex, getActiveVariant(ex));
    state.lastSets[k] = [{ w: 0, r: 12 }, { w: 0, r: 12 }, { w: 0, r: 12 }, { w: 0, r: 12 }]; state.overloadFlags[k] = true;
    ${tickAll('UA')} ${setRpe(7)} finishWorkout();
    return { kept: state.lastSets[k].length, flag: state.overloadFlags[k], h: state.history[0].deload }`);
  check('deload-тренування не переписує робочі сети і прапорці', s.kept === 4 && s.flag === true && s.h === true, JSON.stringify(s));
  s = await js(`skipDeload(); selectDay('LA'); const sess = ensureSession('LA'); return { d: isDeload(), n: sess.ex.la1.length, banner: document.getElementById('plan-banners').textContent.includes('пропущено') }`);
  check('«без розвантаження» → повний обсяг + можна повернути', !s.d && s.n === 4 && s.banner, JSON.stringify(s));
  s = await js(`state.cyclesDone = 0; state.deloadSkipCycle = null; forceDeload(); const a = isDeload(); cancelForcedDeload(); return { a, b: isDeload() }`);
  check('ручне вмикання/вимикання deload', s.a === true && s.b === false);
  s = await js(`state.cyclesDone = 5; state.nextDay = 'LB'; clearWorkoutSessions(); selectDay('LB'); ${tickAll('LB')} ${setRpe(8)} finishWorkout(); return state.cyclesDone`);
  check('завершення Низ B закриває цикл', s === 6);

  section('7. Сон: < 5 год → −1 підхід і без WOD');
  await js(fresh + `selectDay('LA');`);
  s = await js(`stepSleep(0.5); const first = todaySleep(); stepSleep(-0.5); stepSleep(-0.5); stepSleep(-0.5); return { first, now: todaySleep(), low: isLowSleep() }`);
  check('перший тап ставить 6 год, далі крок 0.5', s.first === 6 && s.now === 4.5 && s.low, JSON.stringify(s));
  s = await js(`const sess = ensureSession('LA'); renderWorkout();
    return { sets: WORKOUTS.LA.exercises.map(ex => sess.ex[ex.id].length).join(','), wodHidden: document.getElementById('finisher-container').textContent.includes('WOD сьогодні пропускаємо'), note: document.getElementById('sleep-note').textContent.includes('−1 підхід') }`);
  check('−1 підхід у кожній вправі (min 2)', s.sets === '3,3,3,2,2', s.sets);
  check('WOD сховано, пояснення показано', s.wodHidden && s.note);
  check('«все одно показати WOD»', await js(`showWodAnyway(); return document.getElementById('finisher-container').textContent.includes('EMOM')`));
  s = await js(`ignoreLowSleep(); const sess = ensureSession('LA'); return { low: isLowSleep(), n: sess.ex.la1.length }`);
  check('«почуваюсь норм» → повний обсяг', !s.low && s.n === 4, JSON.stringify(s));
  s = await js(`state.lowSleepIgnoreDate = null; state.cyclesDone = 3; clearWorkoutSessions(); const sess = ensureSession('LA'); return WORKOUTS.LA.exercises.map(ex => sess.ex[ex.id].length).join(',')`);
  check('deload + мало сну → не менше 2 підходів', s === '2,2,2,2,2', s);
  s = await js(`state.cyclesDone = 0; ${tickAll('LA')} ${setRpe(8)} finishWorkout(); const h = state.history[0]; return { sleep: h.sleep, low: h.lowSleep, rep: generateCoachReport().includes('мало сну') }`);
  check('сон і позначка «мало сну» у історії та звіті', s.sleep === 4.5 && s.low && s.rep, JSON.stringify(s));

  section('8. Незавершене тренування з минулого дня');
  await js(fresh);
  s = await js(`selectDay('UB'); const sess = ensureSession('UB'); toggleSetDone('ub1', 0); toggleSetDone('ub1', 1);
    sess.startedOn = shiftDateStr(todayStr(), -1); state.lastOpenDate = '2000-01-01'; maybeNewDay(); renderWorkout();
    return { banner: document.getElementById('plan-banners').textContent.includes('Незавершене тренування'), sel: state.selectedDay }`);
  check('плашка з’являється, день не перемикається', s.banner && s.sel === 'UB', JSON.stringify(s));
  s = await js(`${setRpe(8.5)} finishWorkout(); return { date: state.history[0].date, y: shiftDateStr(todayStr(), -1), banner: document.getElementById('plan-banners').textContent.includes('Незавершене') }`);
  check('завершення записує тренування тією датою', s.date === s.y && !s.banner, JSON.stringify(s));
  s = await js(`selectDay('LB'); const sess = ensureSession('LB'); toggleSetDone('lb1', 0); sess.startedOn = shiftDateStr(todayStr(), -2);
    renderWorkout(); discardStale('LB'); return { gone: countDoneSets('LB') === 0, banner: document.getElementById('plan-banners').textContent.includes('Незавершене') }`);
  check('«Скинути» видаляє незавершене', s.gone && !s.banner);

  // =====================================================================
  section('9. Таймер');
  check('відпочинок завершується вчасно', await js(`startRestTimer(2); await new Promise(r => setTimeout(r, 2600)); return timerState.active === false`));
  s = await js(`startTabata(8, 20, 10); timerState.endAt -= 65000; runTimerTick(); const r = { round: timerState.round, phase: timerState.phase }; stopTimer(); return r;`);
  check('Табата наздоганяє після «сну» екрана', s.round === 3 && s.phase === 'work', JSON.stringify(s));
  check('пауза зупиняє час', await js(`startAmrap(8); toggleTimerPause(); const a = timerState.secsLeft; await new Promise(r => setTimeout(r, 1300)); runTimerTick(); const b = timerState.secsLeft; stopTimer(); return a === b;`));
  check('підхід не вбиває WOD-таймер', await js(`selectDay('LA'); ensureSession('LA'); startEmom(8); toggleSetDone('la1', 1); const m = timerState.mode; stopTimer(); return m === 'EMOM';`));

  section('10. Харчування');
  await js(fresh);
  s = await js(`nutrDate = todayStr(); switchTab('nutrition');
    state.nutrition[shiftDateStr(todayStr(), -1)] = { meals: [{ name: 'A', kcal: 400, p: 30, f: 5, c: 50 }, { name: 'B', kcal: 300, p: 20, f: 4, c: 40 }], water: 0 };
    getDayNutr().meals = [{ name: 'T', kcal: 200, p: 10, f: 2, c: 30 }]; copyYesterdayMeals(); return getDayNutr().meals.map(m => m.name).join(',');`);
  check('«Повторити вчора» додає, а не замінює', s === 'T,A,B', s);
  s = await js(`document.getElementById('cm-name').value = 'Жирне'; document.getElementById('cm-kcal').value = 500; document.getElementById('cm-f').value = 18;
    checkCustomFat(); const w = document.getElementById('cm-fat-warn').style.display; addCustomMeal();
    return { w, alert: document.getElementById('fat-guard-alert').style.display, flagged: document.querySelectorAll('#today-meals-list .fat-warn').length };`);
  check('попередження >10 г жиру в порції', s.w === 'block' && s.alert === 'block' && s.flagged === 1, JSON.stringify(s));
  s = await js(`getDayNutr().mealXp = 0; const x = state.xp; for (let i = 0; i < 10; i++) quickAddIsolate(); return state.xp - x;`);
  check('XP за їжу — максимум 6 разів на день', s === 60 || s === 110, s);

  section('11. Вага');
  s = await js(`const t = todayStr(); state.weights = [];
    for (let d = 28; d >= 0; d -= 2) state.weights.push({ date: shiftDateStr(t, -d), weight: Math.round((68 + (28 - d) * 0.05) * 10) / 10 });
    const st = computeWeightStats(); switchTab('progress'); return { pace: st.pace, stall: st.stall, eta: st.eta, chart: !!document.querySelector('#weight-chart polyline') };`);
  check('темп ≈ +0.35 кг/тиж, без хибного застою', Math.abs(s.pace - 0.35) < 0.03 && !s.stall && s.eta > 0 && s.chart, JSON.stringify(s));
  s = await js(`const t = todayStr(); state.weights = [{ date: shiftDateStr(t, -60), weight: 68 }];
    for (let d = 14; d >= 0; d -= 2) state.weights.push({ date: shiftDateStr(t, -d), weight: 70.5 + (d % 4 ? 0.1 : 0) }); return computeWeightStats().stall;`);
  check('застій після довгого росту виявляється', s === true);

  section('12. Налаштування, бекап, план дня, service worker');
  s = await js(`switchTab('profile'); document.getElementById('set-kcal').value = 2700; document.getElementById('set-fat').value = 50; document.getElementById('set-prot').value = 140; saveSettings(); return state.goals.c`);
  check('вуглеводи рахуються самі', s === 423, s);
  s = await js(`state.history = [{ date: shiftDateStr(todayStr(), -1), day: 'UA' }]; state.weights = [{ date: shiftDateStr(todayStr(), -3), weight: 68.5 }, { date: todayStr(), weight: 68.7 }]; state.lastBackup = null; renderBackupBanner();
    const a = document.getElementById('backup-banner').classList.contains('show'); await exportBackup(); return { a, b: document.getElementById('backup-banner').classList.contains('show') };`);
  check('нагадування про бекап зникає після експорту', s.a && !s.b, JSON.stringify(s));
  s = await js(`state.activeSession = {}; state.nextDay = 'LA'; state.lastOpenDate = '2000-01-01'; maybeNewDay(); const r1 = state.selectedDay;
    state.history = [{ date: shiftDateStr(todayStr(), -2), day: 'UA' }]; state.lastOpenDate = '2000-01-01'; maybeNewDay(); return { r1, r2: state.selectedDay };`);
  check('після тренування → відпочинок, далі → наступне', s.r1 === 'REST' && s.r2 === 'LA', JSON.stringify(s));
  await nav(); await sleep(1500);
  s = await js(`const reg = await navigator.serviceWorker.getRegistration(); const keys = await caches.keys(); return { active: !!(reg && reg.active), keys };`);
  check('service worker активний, кеш створено', s.active && s.keys.some(k => k.startsWith('atlet73-pro-')), JSON.stringify(s));

  // =====================================================================
  section('13. Який день сьогодні (картка циклу)');
  await js(fresh + `state.history = []; state.nextDay = 'UA'; state.selectedDay = 'UA'; renderWorkout();`);
  s = await js(`return { card: document.getElementById('cycle-card').textContent, next: [...document.querySelectorAll('.day-btn')].find(b => b.textContent.includes('наступне'))?.textContent.trim() }`);
  check('свіжий старт: «Сьогодні: Верх A», позначка «▶ наступне»', s.card.includes('Сьогодні: Верх A') && s.next.startsWith('Верх A'), JSON.stringify(s));
  s = await js(`state.history = [{ date: shiftDateStr(todayStr(), -1), day: 'UA' }]; state.nextDay = 'LA'; renderWorkout();
    return { card: document.getElementById('cycle-card').textContent, done: document.querySelectorAll('.cycle-step.done').length, ua: [...document.querySelectorAll('.day-btn')][0].textContent }`);
  check('після вчорашнього тренування — «Сьогодні відпочинок», Верх A ✓', s.card.includes('Сьогодні відпочинок') && s.card.includes('Завтра: Низ A') && s.done === 1 && s.ua.includes('✓'), JSON.stringify(s));
  s = await js(`selectDay('UB'); return document.getElementById('wk-sub').textContent`);
  check('вибір не того дня — попередження «не за циклом»', s.includes('Не за циклом') && s.includes('Низ A'), s);
  s = await js(`selectDay('LA'); return document.getElementById('wk-sub').textContent`);
  check('правильний день без попередження', !s.includes('Не за циклом'), s);
  check('пояснення A/B розгортається', await js(`document.querySelector('#cycle-card a').click(); return document.getElementById('cycle-explain').classList.contains('open')`));

  section('14. Калорії сходинками');
  await js(fresh);
  const plateau = `{ const t = todayStr(); state.weights = [{ date: shiftDateStr(t, -50), weight: 68 }];
    for (let d = 14; d >= 0; d -= 2) state.weights.push({ date: shiftDateStr(t, -d), weight: 70.4 + (d % 4 ? 0.1 : 0) }); }`;
  const gi = (n, val) => `for (let d = 0; d < ${n}; d++) { const k = shiftDateStr(todayStr(), -d); state.nutrition[k] = state.nutrition[k] || { meals: [], water: 0 }; state.nutrition[k].gi = '${val}'; }`;
  s = await js(`${plateau} state.nutrition = {}; ${gi(3, 'ok')} return kcalAdvice()`);
  check('мало відміток ЖКТ → просить відмічати', s && s.type === 'need-gi', JSON.stringify(s));
  s = await js(`state.nutrition = {}; ${gi(9, 'ok')} state.nutrition[todayStr()].gi = 'bad'; return kcalAdvice().type`);
  check('ЖКТ «Важкість» → калорії не піднімаємо', s === 'gi-bad', s);
  s = await js(`state.nutrition = {}; ${gi(9, 'ok')} nutrDate = todayStr(); switchTab('nutrition');
    return { a: kcalAdvice().type, banner: document.getElementById('kcal-advice-nutr').textContent.includes('Підняти до 2650') }`);
  check('вага стоїть + ЖКТ «Легко» → кнопка «Підняти до 2650»', s.a === 'bump' && s.banner, JSON.stringify(s));
  s = await js(`applyKcalBump(); return { kcal: state.goals.kcal, c: state.goals.c, f: state.goals.f, log: state.kcalLog.length, again: kcalAdvice() }`);
  check('+150 ккал лише з вуглеводів, жири без змін', s.kcal === 2650 && s.c === 410 && s.f === 50 && s.log === 1, JSON.stringify(s));
  check('наступна сходинка — не раніше ніж через 2 тижні', s.again === null);
  check('підняття видно у звіті тренеру', await js(`return generateCoachReport().includes('2500 → 2650')`));
  s = await js(`state.kcalLog = []; state.goals.kcal = 2500; snoozeKcal(); return kcalAdvice()`);
  check('«Не зараз» ховає пораду на 3 дні', s === null);

  section('15. Ускладнення при прогресії');
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [{ w: 0, r: 15 }, { w: 0, r: 15 }, { w: 0, r: 15 }, { w: 0, r: 15 }]; state.overloadFlags[k] = true;
    delete state.activeSession.UA; renderWorkout();
    const card = document.querySelectorAll('.ex-card')[0];
    return { banner: card.textContent.includes('Обери, як ускладнити'), first: nextIntensifier(ex, v).id, name: v.name };`);
  check('банер з вибором ускладнення', s.banner, JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    applyIntensify(ex.id);
    return { lvl: state.intensity[k], flag: !!state.overloadFlags[k], reps: state.lastSets[k].map(x => x.r).join(','), sess: state.activeSession.UA.ex[ex.id][0].r,
      tag: document.querySelectorAll('.ex-card')[0].querySelector('.intens-tag')?.textContent, sum: null }`);
  check('ускладнення: рівень 1, прапорець знято, повтори → низ діапазону', s.lvl === 1 && !s.flag && s.reps === '12,12,12,12' && s.sess === 12, JSON.stringify(s));
  check('мітка ⚡ на картці вправи', (s.tag || '').includes('⚡'), s.tag);
  s = await js(`const v = { name: 'Болгарські 1.5-повторення (вбивця квадрів)' }; return intensifierSteps(v).map(x => x.id).join(',')`);
  check('кроки, що вже є в назві, пропускаються', !s.includes('half'), s);
  s = await js(`const ex = WORKOUTS.UA.exercises[2]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.intensity[k] = 2; window.prompt = () => '18'; applyMoreWeight(ex.id);
    return { w: state.lastSets[k].map(x => x.w).join(','), lvl: state.intensity[k], r: state.lastSets[k][0].r, lo: parseRepRange(v.targetReps).lo }`);
  check('«Додати вагу»: нова вага, драбина з початку, повтори з низу', s.w.split(',').every(x => x === '18') && s.lvl === 0 && s.r === s.lo, JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; ${tickAll('UA')} ${setRpe(8.5)} finishWorkout(); return state.history[0].exSummary[0]`);
  check('ускладнення записується в історію / звіт', s.includes('['), s);

  section('16. Драбини ускладнень за типом вправи');
  s = await js(`const f = (d, i, street, vi) => { const ex = WORKOUTS[d].exercises[i]; return (street ? ex.streetVariants : ex.variants)[vi]; };
    const kinds = { pull: exerciseKind(f('UA', 0, true, 0)), swing: exerciseKind(f('LA', 2, false, 2)), lateral: exerciseKind(f('UA', 4, false, 0)), sitouts: exerciseKind(f('LB', 3, false, 0)), floor: exerciseKind(f('UB', 0, false, 0)) };
    const ids = v => intensifierSteps(v).map(x => x.id);
    return { kinds, pull: ids(f('UA', 0, true, 1)), swing: ids(f('LA', 2, false, 2)), onearmSwing: ids(f('LA', 2, false, 0)), tgu: ids(f('LA', 4, false, 0)) };`);
  check('типи: турнік / вибухова / силова / на час', s.kinds.pull === 'bars' && s.kinds.swing === 'ballistic' && s.kinds.lateral === 'strength' && s.kinds.sitouts === 'timed' && s.kinds.floor === 'strength', JSON.stringify(s.kinds));
  check('на турніку немає «+ петля» (вона полегшує)', !s.pull.includes('band') && s.pull.includes('neg'), s.pull.join());
  check('махи гирею без темпу і пауз', !s.swing.includes('tempo') && !s.swing.includes('pause') && s.swing[0] === 'rest', s.swing.join());
  check('«Однорукі махи» — крок «однією рукою» пропущено', !s.onearmSwing.includes('onearm'), s.onearmSwing.join());
  check('турецький підйом без 1.5-повторень', !s.tgu.includes('half'), s.tgu.join());
  await js(fresh + `state.season = 'home'; selectDay('LB');`);
  s = await js(`const ex = WORKOUTS.LB.exercises[3]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [{ w: 0, r: 45 }, { w: 0, r: 45 }, { w: 0, r: 45 }]; state.overloadFlags[k] = true; delete state.activeSession.LB; renderWorkout();
    const txt = document.querySelectorAll('.ex-card')[3].textContent; applyIntensify(ex.id);
    return { txt: txt.includes('на час вправа') && txt.includes('+10 с'), r: state.lastSets[k].map(x => x.r).join(','), sess: state.activeSession.LB.ex[ex.id][0].r, flag: !!state.overloadFlags[k] }`);
  check('вправа на час: «+10 с» → 45 → 55 с, прапорець знято', s.txt && s.r === '55,55,55' && s.sess === 55 && !s.flag, JSON.stringify(s));
  s = await js(`selectDay('LA'); const ex = WORKOUTS.LA.exercises[2]; state.variantChoice['home_la3'] = 2; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [{ w: 16, r: 20 }, { w: 16, r: 20 }, { w: 16, r: 20 }, { w: 16, r: 20 }]; state.overloadFlags[k] = true; delete state.activeSession.LA; ensureSession('LA');
    applyIntensify(ex.id); return { step: currentIntensifier(ex, v).id, r: state.lastSets[k][0].r }`);
  check('вибухова: «Відпочинок −15 с» не скидає повтори', s.step === 'rest' && s.r === 20, JSON.stringify(s));
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, intensity: { 'la3_home_v2': 2, 'ua2_home_v0': 1 } }), 7);
    return { swing: m.intensity['la3_home_v2'], floor: m.intensity['ua2_home_v0'], schema: m.schema }`);
  check('міграція скидає старі рівні лише для не-силових вправ', s.swing === undefined && s.floor === 1 && s.schema === 13, JSON.stringify(s));

  section('17. Техніка виконання');
  s = await js(`const all = []; Object.values(WORKOUTS).forEach(w => w.exercises.forEach(ex => [...(ex.variants || []), ...(ex.streetVariants || [])].forEach(v => all.push(v))));
    const missing = all.filter(v => !howtoFor(v)).map(v => v.name);
    const bad = all.filter(v => { const h = howtoFor(v); return h && (!h.s || !Array.isArray(h.m) || h.m.length < 2 || !h.e || !h.q); }).map(v => v.name);
    const used = new Set(all.map(v => v.name.replace(/\\s*\\(вдома\\)\\s*$/, '')));
    return { n: all.length, missing, bad, unused: Object.keys(HOWTO).filter(k => !used.has(k)) }`);
  check(`опис є для кожної з ${s.n} варіацій`, s.n >= 60 && s.missing.length === 0, s.missing.join(' | '));
  check('кожен опис має старт, ≥2 кроки, помилки й запит для відео', s.bad.length === 0, s.bad.join(' | '));
  check('немає описів для неіснуючих вправ (опечатки в назвах)', s.unused.length === 0, s.unused.join(' | '));
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const card = document.querySelectorAll('.ex-card')[0]; const tip = card.querySelector('.ex-tip'); const before = getComputedStyle(tip).display;
    card.querySelector('.tip-toggle').click(); const a = tip.querySelector('.howto-video');
    return { before, after: getComputedStyle(tip).display, btn: card.querySelector('.tip-toggle').textContent, steps: tip.querySelectorAll('.howto li').length,
      breath: tip.textContent.includes('Дихання'), href: a && a.href, target: a && a.target }`);
  check('кнопка 📖 відкриває техніку з кроками й диханням', s.btn.includes('📖') && s.before === 'none' && s.after === 'block' && s.steps >= 2 && s.breath, JSON.stringify(s));
  check('відео — пошук YouTube у новій вкладці', (s.href || '').startsWith('https://www.youtube.com/results?search_query=') && s.target === '_blank', s.href);
  s = await js(`const v = { name: 'Однорукі махи гирею (One-Arm KB Swing)' }; const d = document.createElement('div'); d.innerHTML = howtoHtml(v); return d.textContent`);
  check('для махів — «вибухове» дихання', s.includes('різкий видих'), s.slice(0, 80));

  section('18. Тренер: що робити сьогодні');
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const cards = document.querySelectorAll('.ex-card');
    const band = cards[0], dual = cards[4];
    return { bandCoach: band.querySelector('.coach-box')?.textContent || '', bandCell: band.querySelector('.no-weight')?.textContent, bandInputs: band.querySelectorAll('.set-row .rep-step input').length, bandTip: band.querySelector('.ex-tip').textContent, dualTarget: dual.querySelector('.ex-target').textContent,
      first: band.querySelector('.coach-box')?.textContent.includes('Сьогодні: по 12'), dualCoach: dual.querySelector('.coach-box')?.textContent || '', dualInputs: dual.querySelectorAll('.set-row .rep-step input').length, dualW: dual.querySelector('.w-btn')?.textContent, dualRows: dual.querySelectorAll('.set-row').length }`);
  check('вправа з петлею: «петля» замість 0 кг і порада, як підібрати натяг', (s.bandCell || '').includes('петля') && s.bandInputs === 4 && s.bandTip.includes('натяг') && s.bandCoach.includes('Шлях') && s.first, JSON.stringify(s));
  check('гантелі 2×: «по N кг у кожній руці»', s.dualTarget.includes('2×5 кг') && s.dualInputs === s.dualRows && s.dualW === '2×5кг', s.dualCoach);
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [{ w: 0, r: 13 }, { w: 0, r: 15 }, { w: 0, r: 12 }, { w: 0, r: 11 }]; delete state.activeSession.UA; renderWorkout();
    return { reps: state.activeSession.UA.ex[ex.id].map(x => x.r).join(','), txt: document.querySelectorAll('.ex-card')[0].querySelector('.coach-box').textContent }`);
  check('мета = минулий раз +1, не вище стелі (15)', s.reps === '14,15,13,12' && s.txt.includes('14 · 15 · 13 · 12'), JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [15, 15, 15, 15].map(r => ({ w: 0, r })); state.overloadFlags[k] = true; delete state.activeSession.UA; ensureSession('UA'); applyIntensify(ex.id);
    delete state.activeSession.UA; renderWorkout();
    return { reps: state.activeSession.UA.ex[ex.id].map(x => x.r).join(','), txt: document.querySelectorAll('.ex-card')[0].querySelector('.coach-box').textContent }`);
  check('після нового кроку — з низу діапазону, без +1', s.reps === '12,12,12,12' && s.txt.includes('Новий крок'), JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[2]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [{ w: 30, r: 8 }, { w: 30, r: 7 }, { w: 30, r: 7 }, { w: 30, r: 6 }]; delete state.activeSession.UA; renderWorkout();
    return document.querySelectorAll('.ex-card')[2].querySelector('.coach-box').textContent`);
  check('замало повторів з вагою → порада зменшити вагу', s.includes('зменшити до'), s);
  s = await js(`state.sleepLog[todayStr()] = 4; const ex = WORKOUTS.UA.exercises[0]; const k = varKey(ex, getActiveVariant(ex));
    state.lastSets[k] = [12, 12, 12, 12].map(r => ({ w: 0, r })); delete state.activeSession.UA; renderWorkout();
    return { reps: state.activeSession.UA.ex[ex.id].map(x => x.r).join(','), txt: document.querySelectorAll('.ex-card')[0].querySelector('.coach-box').textContent }`);
  check('поганий сон → повтори як минулого разу, «Легкий день», 3 підходи', s.reps === '12,12,12' && s.txt.includes('Легкий день: 12 · 12 · 12 —'), JSON.stringify(s));

  section('19. Вага по наростаючій + динаміка');
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const f = (d, i, vi) => WORKOUTS[d].exercises[i].variants[vi];
    const sp = v => weightPlan(v).start;
    return { row: sp(f('UA', 2, 2)), lat: sp(f('UA', 4, 0)), kb: sp(f('UA', 3, 0)), bst: sp(f('LA', 1, 0)), zp: sp(Object.values(WORKOUTS).flatMap(w => w.exercises.flatMap(e => e.variants)).find(v => v.name.startsWith('Z-Press'))), single: sp(f('UA', 1, 2)) }`);
  check('старт: 2×15 → 2×12,5, 2×5 як є, гиря → гантель 12,5, гиря+гантель → 2×12,5, одна гантель 12,5', s.row === 25 && s.lat === 10 && s.kb === 12.5 && s.bst === 25 && s.zp === 25 && s.single === 12.5, JSON.stringify(s));
  s = await js(`state.variantChoice['home_ua3'] = 2; delete state.activeSession.UA; renderWorkout();
    const ex = WORKOUTS.UA.exercises[2]; return { w: state.activeSession.UA.ex[ex.id].map(x => x.w).join(','), txt: document.querySelectorAll('.ex-card')[2].querySelector('.coach-box').textContent, target: document.querySelectorAll('.ex-card')[2].querySelector('.ex-target').textContent }`);
  check('перший раз — по 12,5 кг у руці + план нарощування', s.w === '25,25,25,25' && s.txt.includes('+2,5 кг у руку') && s.target.includes('2×12,5 кг'), JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[2]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [15, 15, 15, 15].map(r => ({ w: 25, r })); state.overloadFlags[k] = true; delete state.activeSession.UA; renderWorkout();
    const ban = document.querySelectorAll('.ex-card')[2].querySelector('.overload-banner').textContent; applyWeightStep(ex.id);
    return { ban, w: state.lastSets[k].map(x => x.w).join(','), r: state.lastSets[k][0].r, sess: state.activeSession.UA.ex[ex.id].map(x => x.w + 'x' + x.r).join(','), flag: !!state.overloadFlags[k] }`);
  check('закрив верх → тренер радить +2,5 у руку', s.ban.includes('радить додати вагу') && s.ban.includes('по 15 кг'), s.ban);
  check('після кроку: по 15 (30), повтори з 12, прапорець знято', s.w === '30,30,30,30' && s.r === 12 && s.sess === '30x12,30x12,30x12,30x12' && !s.flag, JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[2]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [15, 15, 15, 15].map(r => ({ w: 30, r })); state.overloadFlags[k] = true; delete state.activeSession.UA; renderWorkout();
    return document.querySelectorAll('.ex-card')[2].querySelector('.overload-banner').textContent`);
  check('на стелі 15 кг — далі ускладнення технікою', !s.includes('радить додати вагу') && s.includes('Обери, як ускладнити'), s.slice(0, 120));
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, season: 'home', variantChoice: { home_ua3: 2 },
      lastSets: { ua3_home_v2: [{ w: 30, r: 12 }, { w: 30, r: 12 }], ua3_home_v0: [{ w: 20, r: 10 }], ua5_home_v0: [{ w: 10, r: 15 }] },
      activeSession: { UA: { ex: { ua3: [{ w: 30, r: 12, done: false }, { w: 30, r: 12, done: true }] } } } }), 8);
    return { row: m.lastSets.ua3_home_v2.map(x => x.w).join(','), manual: m.lastSets.ua3_home_v0[0].w, lat: m.lastSets.ua5_home_v0[0].w, sess: m.activeSession.UA.ex.ua3.map(x => x.w).join(','), schema: m.schema }`);
  check('міграція: старий дефолт 30 → 25, ручні ваги й відмічені підходи не чіпає', s.row === '25,25' && s.manual === 20 && s.lat === 10 && s.sess === '25,30' && s.schema === 13, JSON.stringify(s));
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`state.variantChoice['home_ua3'] = 2; delete state.activeSession.UA; ensureSession('UA'); ${tickAll('UA')} ${setRpe(8)} finishWorkout();
    const k = varKey(WORKOUTS.UA.exercises[2], getActiveVariant(WORKOUTS.UA.exercises[2])); switchTab('progress');
    return { log: state.exLog[k], html: document.getElementById('ex-dynamics').textContent }`);
  check('журнал вправи записується при завершенні', s.log && s.log.length === 1 && s.log[0].w[0] === 25 && s.log[0].r.length === 4, JSON.stringify(s.log));
  check('«Динаміка вправ» на вкладці «Прогрес»', s.html.includes('по 12,5 кг') && s.html.includes('12·12·12·12'), s.html.slice(0, 200));

  section('20. Вагу ставить тренер, оновлення додатка');
  await js(fresh + `state.season = 'home'; selectDay('UA'); state.variantChoice['home_ua3'] = 2; delete state.activeSession.UA; renderWorkout();`);
  s = await js(`const c = document.querySelectorAll('.ex-card')[2]; const ex = WORKOUTS.UA.exercises[2]; const arr = state.activeSession.UA.ex[ex.id];
    const before = c.querySelector('.w-btn').textContent, numInputs = c.querySelectorAll('.set-row input').length;
    toggleSetDone(ex.id, 0); stopTimer(); window.prompt = () => '11,25'; editWeight(ex.id, 1);
    return { before, numInputs, w: arr.map(x => x.w).join(','), lbl: document.querySelectorAll('.ex-card')[2].querySelectorAll('.w-btn')[1].textContent }`);
  check('вага — кнопка «2×12,5», а не поле вводу (поля лише для повторів)', s.before === '2×12,5кг' && s.numInputs === 4, JSON.stringify(s));
  check('зміна ваги: «у кожній руці» 11,25 → 22,5 для цього й наступних підходів', s.w === '25,22.5,22.5,22.5' && s.lbl === '2×11,25кг', JSON.stringify(s));
  s = await js(`switchTab('profile'); return document.getElementById('app-version-lbl').textContent === APP_VERSION`);
  check('версія показана на вкладці «Атлет»', s);
  s = await js(`let reloaded = 0; doReload = () => { reloaded++; }; const of = window.fetch; sessionStorage.clear();
    window.fetch = async () => new Response("const APP_VERSION = '" + APP_VERSION + "';"); const same = await checkForUpdate(true);
    window.fetch = async () => new Response("const APP_VERSION = '9999.01.01-z';"); const diff = await checkForUpdate(true); const again = await checkForUpdate(true);
    window.fetch = of; return { same, diff, again, reloaded }`);
  check('нова версія на сайті → перезавантаження (один раз, без циклу)', !s.same && s.diff && !s.again && s.reloaded === 1, JSON.stringify(s));

  section('21. Новий екран: гирі з 12,5, перший тиждень, «Як пройшло?»');
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, season: 'home', lastSets: { ua4_home_v0: [{ w: 16, r: 8 }], la2_home_v0: [{ w: 28.5, r: 10 }] } }), 9);
    return { kb: m.lastSets.ua4_home_v0[0].w, bst: m.lastSets.la2_home_v0[0].w }`);
  check('міграція: гиря 16 → гантель 12,5; B-stance 28,5 → 2×12,5', s.kb === 12.5 && s.bst === 25, JSON.stringify(s));
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const c = document.querySelectorAll('.ex-card')[3]; const ex = WORKOUTS.UA.exercises[3]; const v = getActiveVariant(ex);
    return { target: c.querySelector('.ex-target').textContent, w: c.querySelector('.w-btn').textContent, plan: weightPlan(v) }`);
  check('жим гирі: «гантель 12,5 кг» замість гирі 16', s.target.includes('гантель 12,5 кг') && s.w === '12,5кг' && s.plan.cap === 16, JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[3]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [10, 10, 10, 10].map(r => ({ w: 15, r })); state.overloadFlags[k] = true; delete state.activeSession.UA; renderWorkout();
    const ban = document.querySelectorAll('.ex-card')[3].querySelector('.overload-banner').textContent; applyWeightStep(ex.id); return { ban, w: state.lastSets[k][0].w }`);
  check('після 15 кг — «Переходь на гирю 16 кг»', s.ban.includes('Переходь на гирю 16 кг') && s.w === 16, JSON.stringify(s));
  s = await js(`state.blockStart = todayStr(); delete state.activeSession.UA; renderWorkout(); const ex = WORKOUTS.UA.exercises[0];
    return { n: state.activeSession.UA.ex[ex.id].length, sets: ex.sets, sub: document.getElementById('wk-sub').textContent }`);
  check('перший тиждень етапу — на 1 підхід менше', s.n === s.sets - 1 && s.sub.includes('на 1 підхід менше'), JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; const r0 = state.activeSession.UA.ex[ex.id][0].r; stepReps(ex.id, 0, 1); const r1 = state.activeSession.UA.ex[ex.id][0].r; stepReps(ex.id, 0, -2);
    return { r0, r1, r2: state.activeSession.UA.ex[ex.id][0].r }`);
  check('кнопки − / + змінюють повтори', s.r1 === s.r0 + 1 && s.r2 === s.r0 - 1, JSON.stringify(s));
  s = await js(`document.querySelector('#rpe-pick button[data-rpe="8"]').click();
    return { v: document.getElementById('wk-rpe').value, active: document.querySelector('#rpe-pick button.active')?.dataset.rpe, touched: rpeTouched }`);
  check('«Як пройшло?» → кнопка «Нормально» ставить RPE 8', s.v === '8' && s.active === '8' && s.touched, JSON.stringify(s));
  s = await js(`const p = document.getElementById('day-picker'); const before = p.classList.contains('open'); toggleDayPicker(); return { before, after: p.classList.contains('open'), title: document.getElementById('wk-title').textContent }`);
  check('вибір дня/місця схований під кнопкою; заголовок — просто «Верх A»', !s.before && s.after && s.title === 'Верх A', JSON.stringify(s));

  section('22. Актуальність порад для дому');
  s = await js(`const all = []; Object.values(WORKOUTS).forEach(w => w.exercises.forEach(ex => [...ex.variants, ...(ex.streetVariants || [])].forEach(v => all.push(v))));
    const bad = all.filter(v => /\\d+\\s*кг|RIR|LLP|stretch-mediated|Maeo|[Аа]кому?одую|SFR/.test(v.tip)).map(v => v.name);
    return { bad, n: all.length }`);
  check('поради без старих ваг і жаргону', s.bad.length === 0, s.bad.join(' | '));
  s = await js(`const f = n => Object.values(WORKOUTS).flatMap(w => w.exercises.flatMap(e => e.variants)).find(v => v.name.startsWith(n));
    return { zott: weightPlan(f('Згинання Зоттмана')).start, arn: weightPlan(f('Жим Арнольда')).start, row: weightPlan(f('Тяга гантелей у нахилі')).start, lat: weightPlan(f('Махи в сторони')).start }`);
  check('старт: руки 2×10, тяга 2×12,5, махи 2×5', s.zott === 20 && s.arn === 20 && s.row === 25 && s.lat === 10, JSON.stringify(s));
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, prs: [{ id: 'pr1', name: 'x', val: '2×15 кг' }, { id: 'pr3', name: 'мій', val: '12 повт' }] }), 10);
    return { p1: m.prs[0].val, p3: m.prs[1].val }`);
  check('вигадані рекорди скинуто, свої — збережено', s.p1 === '—' && s.p3 === '12 повт', JSON.stringify(s));
  await js(fresh + `state.season = 'home'; state.variantChoice['wod_LB'] = 1; selectDay('LB');`);
  s = await js(`renderWorkout(); return document.getElementById('finisher-container').textContent`);
  check('«Суто дім»: WOD без турніка', !s.includes('на турніку') && s.includes('петлі від батареї'), s.slice(0, 160));
  s = await js(`const ex = WORKOUTS.LB.exercises[0]; const c = document.querySelectorAll('.ex-card')[0]; return { tip: c.querySelector('.ex-tip').textContent, title: c.querySelector('.ex-name').textContent }`);
  check('гирьова вправа з гантеллю: є пояснення, як робити', s.tip.includes('З гантеллю так само') && !/гир/i.test(s.title), JSON.stringify(s).slice(0, 200));

  section('23. Крок +2,5 кг, без борцівських вправ, 2500 ккал');
  s = await js(`const ex = WORKOUTS.UA.exercises[3]; const v = getActiveVariant(ex); const k = varKey(ex, v);
    state.lastSets[k] = [10, 10, 10, 10].map(r => ({ w: 12.5, r })); state.overloadFlags[k] = true; selectDay('UA'); delete state.activeSession.UA; renderWorkout();
    const ban = document.querySelectorAll('.ex-card')[3].querySelector('.overload-banner').textContent; applyWeightStep(ex.id); return { ban, w: state.lastSets[k][0].w, step: DB_STEP }`);
  check('гирьова вправа: гантель 12,5 → 15 (крок 2,5)', s.step === 2.5 && s.w === 15, JSON.stringify(s));
  s = await js(`const txt = JSON.stringify(WORKOUTS) + JSON.stringify(HOWTO) + JSON.stringify(RANKS) + JSON.stringify(LADDERS);
    return { bad: (txt.match(/борц|борець|спрол|sprawl|wrestl|шиї|Sit-Out|Shot Drill/gi) || []), lb4: WORKOUTS.LB.exercises[3].variants.map(v => exerciseKind(v) + ':' + (!!howtoFor(v))) }`);
  check('жодних борцівських вправ і слів у програмі', s.bad.length === 0, s.bad.join(','));
  check('кор-кола на килимку: на час і з описом техніки', s.lb4.every(x => x === 'timed:true'), s.lb4.join(','));
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, season: 'home', goals: { kcal: 2700, p: 140, f: 50, c: 423 }, kcalLog: [{ date: '2026-12-01', from: 2550, to: 2700 }],
      lastSets: { ua3_home_v2: [{ w: 27.5, r: 12 }], ua4_home_v0: [{ w: 13.75, r: 8 }, { w: 16, r: 8 }] } }), 11);
    return { kcal: m.goals.kcal, row: m.lastSets.ua3_home_v2[0].w, kb: m.lastSets.ua4_home_v0.map(x => x.w).join(','), dk: defaultState().goals.kcal, dc: defaultState().goals.c }`);
  check('міграція: підняті калорії не чіпає; 2×13,75 → 2×12,5; 13,75 → 12,5, гиря 16 лишається', s.kcal === 2700 && s.row === 25 && s.kb === '12.5,16' && s.dk === 2500 && s.dc === 373, JSON.stringify(s));
  s = await js(`nutrDate = todayStr(); switchTab('nutrition'); return document.getElementById('nutr-kcal-goal').textContent`);
  check('вкладка «Харчування»: ціль з налаштувань', s.trim() === '/ ' + await js('return state.goals.kcal'), s);

  section('24. Розминка і нагадування');
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const c = document.querySelector('#warmup-container .warmup-card'); return { title: c.querySelector('.card-title').textContent, n: c.querySelectorAll('.wu-step').length, before: document.getElementById('warmup-container').compareDocumentPosition(document.getElementById('exercises-container')) & 4 }`);
  check('Верх: картка «Розминка верху · 4 хв» над вправами, 7 кроків', s.title.includes('Розминка верху · 4 хв') && s.n === 7 && s.before, JSON.stringify(s));
  s = await js(`startWarmup(); const a = { mode: timerState.mode, lbl: document.getElementById('timer-mode-lbl').textContent, ext: document.getElementById('timer-extra').textContent, cur: document.querySelector('.wu-step.cur .wu-t').textContent };
    skipWarmupStep(); a.step = timerState.step; a.cur2 = [...document.querySelectorAll('.wu-step')].findIndex(x => x.classList.contains('cur'));
    timerState.endAt = Date.now() - 100; runTimerTick(); a.auto = timerState.step; return a`);
  check('таймер розминки: «РОЗМИНКА 1/7», назва кроку, «Далі» і автоперехід', s.mode === 'WARMUP' && s.lbl === 'РОЗМИНКА 1/7' && s.ext === 'Кола плечима' && s.step === 1 && s.cur2 === 1 && s.auto === 2, JSON.stringify(s));
  s = await js(`timerState.step = timerState.steps.length - 1; timerState.endAt = Date.now() - 100; runTimerTick();
    return { active: timerState.active, done: state.activeSession.UA.warmup, txt: document.getElementById('warmup-container').textContent }`);
  check('останній крок → розминка зроблена, таймер вимкнено', !s.active && s.done === true && s.txt.includes('Розминка зроблена'), JSON.stringify(s));
  s = await js(`${tickAll('UA')} ${setRpe(8)} finishWorkout(); return { wu: state.history[0].warmup, rep: generateCoachReport().includes('[без розминки]') }`);
  check('розминка записана в історію, у звіті без позначки', s.wu === true && !s.rep, JSON.stringify(s));
  await js(fresh + `state.season = 'home'; selectDay('LB');`);
  s = await js(`const t = document.querySelector('#warmup-container .card-title').textContent; finishWarmup(); return { t, done: state.activeSession.LB.warmup, timer: timerState.active }`);
  check('Низ: «Розминка низу»; «Вже розім’явся» без таймера', s.t.includes('Розминка низу') && s.done === true && !s.timer, JSON.stringify(s));
  s = await js(`const ics = buildIcs(new Date(2026, 11, 25, 10, 0)); const lines = ics.split('\\r\\n');
    return { ev: (ics.match(/BEGIN:VEVENT/g) || []).length, weigh: ics.includes('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,SA'), start: /DTSTART:20261226T073000/.test(ics), daily: ics.includes('DTSTART:20261225T180000'), sun: ics.includes('DTSTART:20261227T200000'),
      maxLen: Math.max(...lines.map(l => new TextEncoder().encode(l).length)), alarm: (ics.match(/TRIGGER:PT0M/g) || []).length, crlf: !/[^\\r]\\n/.test(ics) }`);
  check('.ics: 4 події, повтори, DTSTART у правильні дні, рядки ≤ 75 байт, нагадування', s.ev === 4 && s.weigh && s.start && s.daily && s.sun && s.maxLen <= 75 && s.alarm === 4 && s.crlf, JSON.stringify(s));
  s = await js(`switchTab('profile'); const el = document.getElementById('rem-weigh'); const v0 = document.getElementById('rem-train').value; el.value = ''; readReminderInputs();
    const n = reminderList().length; const link = googleReminderLink(reminderList()[0], new Date(2026, 11, 25, 10, 0)); state.reminders.weigh = '07:30';
    return { v0, n, link: decodeURIComponent(link) }`);
  check('порожнє поле — без нагадування; Google-посилання з повтором', s.v0 === '18:00' && s.n === 3 && s.link.includes('recur=RRULE:FREQ=DAILY') && s.link.includes('dates=20261225T180000/20261225T181500'), JSON.stringify(s).slice(0, 300));
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, reminders: undefined }), 12); return m.reminders`);
  check('міграція: нагадування за замовчуванням', s && s.train === '18:00' && s.report === '20:00', JSON.stringify(s));

  section('25. Де тренуєшся сьогодні — на виду');
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`const c = document.getElementById('loc-card'); return { inPicker: !!c.closest('#day-picker'), btns: c.querySelectorAll('.loc-btn').length, hint: c.querySelector('.loc-hint').textContent, active: c.querySelector('.loc-btn.active-home')?.textContent }`);
  check('Верх A: перемикач у картці «Сьогодні», не схований; вдома — петля', !s.inPicker && s.btns === 2 && s.active === '🏠 Вдома' && s.hint.includes('Усе вдома'), JSON.stringify(s));
  s = await js(`setLocationMode('street'); const c = document.getElementById('loc-card'); return { season: state.season, hint: c.querySelector('.loc-hint').textContent, active: c.querySelector('.loc-btn.active-street')?.textContent, ex1: document.querySelector('.ex-card .ex-name').textContent }`);
  check('один дотик → турнік і бруси: підказка й вправи змінились', s.season === 'street' && s.active === '🌳 Турнік і бруси' && s.hint.includes('Спершу на майданчик') && /Підтягування/.test(s.hint) && /Підтягування/.test(s.ex1), JSON.stringify(s));
  s = await js(`selectDay('LA'); return { btns: document.querySelectorAll('#loc-card .loc-btn').length, txt: document.getElementById('loc-card').textContent }`);
  check('Низ A: турнік не потрібен — без перемикача', s.btns === 0 && s.txt.includes('все вдома'), JSON.stringify(s));
  s = await js(`selectDay('LB'); return document.getElementById('loc-card').textContent`);
  check('Низ B: зміниться лише WOD', s.includes('лише WOD'), s);
  s = await js(`selectDay('REST'); return document.getElementById('loc-card').innerHTML`);
  check('день відпочинку — без перемикача', s === '', s);

  section('26. Один прогрес на вправу — вдома чи на майданчику');
  await js(fresh + `state.season = 'home'; selectDay('UA');`);
  s = await js(`state.variantChoice['home_ua3'] = 2; const ex = WORKOUTS.UA.exercises[2], k = varKey(ex, getActiveVariant(ex)); state.lastSets[k] = [13, 13, 13, 13].map(r => ({ w: 25, r }));
    state.season = 'street'; delete state.activeSession.UA; renderWorkout(); const k2 = varKey(ex, getActiveVariant(ex));
    return { k, k2, reps: state.activeSession.UA.ex.ua3.map(x => x.r).join(','), w: state.activeSession.UA.ex.ua3[0].w }`);
  check('тяга гантелей після майданчика: той самий ключ, тренер веде далі (13 → 14)', s.k === s.k2 && s.reps.startsWith('14') && s.w === 25, JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[1]; state.variantChoice['street_ua2'] = 2; const v = getActiveVariant(ex); return { name: v.name, key: varKey(ex, v) }`);
  check('«(вдома)» у вуличному списку = та сама вправа, що й удома', s.key === 'ua2_home_v0', JSON.stringify(s));
  s = await js(`const ex = WORKOUTS.UA.exercises[0]; state.variantChoice['street_ua1'] = 0; return varKey(ex, getActiveVariant(ex))`);
  check('підтягування — окрема історія (ua1_street_v0)', s === 'ua1_street_v0', s);
  s = await js(`const m = migrateState(Object.assign(defaultState(), { history: [], nutrition: {}, season: 'street', variantChoice: { street_la1: 1 },
      lastSets: { ua3_home_v2: [{ w: 25, r: 12 }], ua3_street_v2: [{ w: 25, r: 14 }], ua2_street_v2: [{ w: 0, r: 11 }], ua1_street_v0: [{ w: 0, r: 8 }] },
      exLog: { ua3_home_v2: [{ d: '2026-12-01', w: [25], r: [12] }], ua3_street_v2: [{ d: '2026-12-10', w: [25], r: [14] }] },
      intensity: { la3_street_v0: 1 }, overloadFlags: { ua3_street_v2: true } }), 12);
    return { row: m.lastSets.ua3_home_v2[0].r, gone: !('ua3_street_v2' in m.lastSets), log: m.exLog.ua3_home_v2.map(x => x.d).join(','), push: m.lastSets.ua2_home_v0 && m.lastSets.ua2_home_v0[0].r,
      pull: m.lastSets.ua1_street_v0[0].r, int: m.intensity.la3_home_v0, flag: m.overloadFlags.ua3_home_v2, vc: m.variantChoice.home_la1, schema: m.schema }`);
  check('міграція: розділена історія зведена (новіша перемагає), підтягування не чіпає', s.row === 14 && s.gone && s.log === '2026-12-01,2026-12-10' && s.push === 11 && s.pull === 8 && s.int === 1 && s.flag === true && s.vc === 1 && s.schema === 13, JSON.stringify(s));

  section('27. Дні строго по черзі');
  await js(fresh + `state.nextDay = 'UA'; selectDay('UA');`);
  s = await js(`const btns = [...document.querySelectorAll('#day-selector .day-btn')]; const locked = btns.filter(b => b.classList.contains('locked')).map(b => b.textContent.trim().split(/\\s+/).slice(0, 3).join(' '));
    btns[2].click(); const afterLocked = state.selectedDay; btns[4].click(); const afterRest = state.selectedDay;
    document.querySelectorAll('#day-selector .day-btn')[0].click(); return { n: locked.length, afterLocked, afterRest, back: state.selectedDay }`);
  check('3 тренувальні дні під 🔒; клік не перемикає; відпочинок і наступний — можна', s.n === 3 && s.afterLocked === 'UA' && s.afterRest === 'REST' && s.back === 'UA', JSON.stringify(s));
  s = await js(`state.activeSession.LB = { ex: { lb1: [{ w: 12.5, r: 5, done: true }] } }; renderWorkout(); return dayAllowed('LB')`);
  check('розпочатий день можна відкрити, щоб завершити', s === true);

  section('28. Фідбек користувача: 8 повт болгарських, б/в, «Як» на фінішери, персональне харчування');
  await js(fresh + `selectDay('LA');`);
  s = await js(`const ex = WORKOUTS.LA.exercises[0], v = getActiveVariant(ex), k = varKey(ex, v);
    state.lastSets[k] = [8, 8, 8, 8].map(r => ({ w: 25, r })); delete state.activeSession.LA;
    const sess = ensureSession('LA');
    const ex2 = WORKOUTS.LA.exercises[1], v2 = getActiveVariant(ex2), k2 = varKey(ex2, v2);
    state.lastSets[k2] = [8, 8, 8, 8].map(r => ({ w: 25, r })); delete state.activeSession.LA;
    const sess2 = ensureSession('LA');
    return { la1Range: v.targetReps, la1Next: sess.ex.la1.map(x => x.r).join(','), la2Next: sess2.ex.la2.map(x => x.r).join(',') }`);
  check('болгарські 8–12: після 8 повторів веде на 9 (і на 10–12 вправах теж 8 → 9, без стрибка на 10)', s.la1Range === '8–12/н' && s.la1Next === '9,9,9,9' && s.la2Next === '9,9,9,9', JSON.stringify(s));
  s = await js(`toggleNoWeight('la1'); const wAfter = state.activeSession.LA.ex.la1[0].w;
    const cardTxt = document.querySelectorAll('.ex-card')[0].textContent;
    window.prompt = () => '0'; editWeight('la2', 0); const wZero = state.activeSession.LA.ex.la2[0].w;
    toggleNoWeight('la1'); const wBack = state.activeSession.LA.ex.la1[0].w;
    return { wAfter, hasBv: cardTxt.includes('б/в') && cardTxt.includes('без ваги'), wZero, wBack }`);
  check('«Без ваги» ставить 0 (б/в), editWeight приймає 0, повторний клік повертає вагу', s.wAfter === 0 && s.hasBv && s.wZero === 0 && s.wBack === 25, JSON.stringify(s));
  s = await js(`const titles = []; Object.values(WORKOUTS).forEach(w => {
      if (!w.finisher.isWod) titles.push(w.finisher.title);
      else w.finisher.variants.forEach(v => { titles.push(v.title); if (v.home) titles.push(v.home.title); });
    });
    const missing = titles.filter(t => !FINISHER_HOWTO[t]);
    const tipBefore = getComputedStyle(document.getElementById('finisher-tip')).display;
    toggleFinisherTip();
    const tipAfter = getComputedStyle(document.getElementById('finisher-tip')).display;
    const steps = document.querySelectorAll('#finisher-tip li').length;
    selectDay('UA'); const uaBtn = !!document.querySelector('#finisher-container .tip-toggle');
    return { n: titles.length, missing, tipBefore, tipAfter, steps, uaBtn }`);
  check(`кнопка «📖 Як» і повний опис для всіх ${s.n} фінішерів і WOD`, s.n >= 9 && s.missing.length === 0 && s.tipBefore === 'none' && s.tipAfter === 'block' && s.steps >= 2 && s.uaBtn, JSON.stringify(s));
  s = await js(`nutrDate = todayStr(); switchTab('nutrition');
    const sel = document.getElementById('cm-preset'); sel.value = 'catfish'; onPresetSelect();
    document.getElementById('cm-qty').value = 150; onPresetQty();
    const fish = { name: document.getElementById('cm-name').value, kcal: Number(document.getElementById('cm-kcal').value), f: Number(document.getElementById('cm-f').value), warn: document.getElementById('cm-fat-warn').style.display };
    sel.value = ''; cmKcalManual = false; document.getElementById('cm-kcal').value = '';
    document.getElementById('cm-p').value = 30; document.getElementById('cm-f').value = 5; document.getElementById('cm-c').value = 50; autoCalcKcal();
    const autoK = Number(document.getElementById('cm-kcal').value);
    toggleSupp('creatine'); const cr = getDayNutr().creatine;
    const allReadySafe = MEAL_TEMPLATES.filter(m => m.cat === 'Готові прийоми').every(m => m.f <= MEAL_FAT_LIMIT);
    return { fish, autoK, cr, allReadySafe, dbCount: FOOD_DB.length }`);
  check('авто-підтягування ккал по грамах (сом 150г → 225 ккал, 13.5г Ж + попередження), авто-ккал з БЖВ, креатин', s.fish.kcal === 225 && s.fish.f === 13.5 && s.fish.warn === 'block' && s.autoK === 365 && s.cr === true && s.allReadySafe && s.dbCount >= 24, JSON.stringify(s));

  section('29. Особиста нотатка вправи + Збір тарілки (жир всього прийому)');
  await js(fresh + `selectDay('LA');`);
  s = await js(`window.prompt = () => 'Стопа <b>на край</b> килимка'; editExNote('la1');
    const pin = document.querySelectorAll('.ex-card')[0].querySelector('.ex-pin');
    const rawHtml = pin ? pin.querySelectorAll('b').length : -1;
    const txt = pin ? pin.textContent : '';
    window.prompt = () => ''; editExNote('la1');
    const gone = !document.querySelectorAll('.ex-card')[0].querySelector('.ex-pin');
    return { txt, rawHtml, gone }`);
  check('📌 нотатка зберігається на картці, екранується й видаляється при порожньому вводі', s.txt.includes('Стопа <b>на край</b> килимка') && s.rawHtml === 0 && s.gone, JSON.stringify(s));
  s = await js(`nutrDate = todayStr(); switchTab('nutrition'); clearPlate();
    const sel = document.getElementById('pl-preset');
    sel.value = 'rice'; onPlatePresetSelect(); addPlateItem();
    sel.value = 'drumsticks'; onPlatePresetSelect(); addPlateItem();
    const sum1 = document.getElementById('plate-summary').textContent;
    const warn1 = document.getElementById('plate-fat-warn').style.display;
    document.getElementById('pl-save-fav').checked = true;
    const beforeMeals = getDayNutr().meals.length;
    commitPlate();
    const afterMeals = getDayNutr().meals.length;
    const savedFav = state.customMeals.some(m => m.name.includes('Рис') && m.name.includes('Гомілки'));
    return { sum1, warn1, diff: afterMeals - beforeMeals, savedFav, plateCleared: plateItems.length === 0 }`);
  check('🍽️ тарілка сумує продукти, ловить >10г жиру всього прийому, зберігає в ⭐ Мої й пише як 1 прийом', s.sum1.includes('11.2г') && s.warn1 === 'block' && s.diff === 1 && s.savedFav && s.plateCleared, JSON.stringify(s));
  s = await js(`const t = todayStr(), y = shiftDateStr(t, -1), d2 = shiftDateStr(t, -2), d3 = shiftDateStr(t, -3);
    state.history = [{ date: t, day: 'LA', short: 'Низ A', rpe: 8 }, { date: d2, day: 'UA', short: 'Верх A', rpe: 8 }];
    state.restDaysDone = []; state.streak = 1; state.lastActiveDate = t;
    switchTab('progress');
    const autoGreen = document.querySelectorAll('#activity-heatmap .hm-cell.rest').length;
    const autoStreak = displayStreak();
    toggleCalendarDay(d3);
    const extraAdded = state.restDaysDone.includes(d3) && document.querySelectorAll('#activity-heatmap .hm-cell.rest').length === 2;
    toggleCalendarDay(d3);
    const extraRemoved = !state.restDaysDone.includes(d3);
    return { autoGreen, autoStreak, extraAdded, extraRemoved }`);
  check('плановий відпочинок після тренування стає зеленим ✓ і тримає серію 🔥 3 автоматично + 2-й вихідний можна відмітити кліком', s.autoGreen === 1 && s.autoStreak === 3 && s.extraAdded && s.extraRemoved, JSON.stringify(s));
} catch (e) {
  fail++; console.log('  ✗ ВИНЯТОК:', e.message);
}

console.log(`\nJS-помилки на сторінці: ${errors.length ? '\n  ' + errors.join('\n  ') : 'немає'}`);
console.log(`РЕЗУЛЬТАТ: ${pass} пройшло, ${fail} впало`);
ws.close(); chrome.kill(); server.close();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(fail || errors.length ? 1 : 0);
