// The "printing" screen from the design: a paper sheet feeds through a SELPHY in yellow,
// magenta, cyan and gloss passes, lands on a pile, then counts down back to the start.
// The real print goes out over AirPrint; this shows roughly what the SELPHY is doing.
const PASSES = [['yellow', '#e0b300'], ['magenta', '#c8327a'], ['cyan', '#1593b8'], ['gloss coat', '#9a978f']];
const BLOCKS = ['#fbfaf7', '#f5e7a1', '#efc0ab', '#cbc5c1', '#e4e1d9'];
// Timed to feel like the real SELPHY: about 10 s before the paper moves,
// then roughly 5 s for each of the yellow, magenta, cyan and gloss passes.
const DELAY = 10000;            // from "Sent to printer" to the first pass
const STEP = 5000;              // one colour pass
const GLOSS = STEP + 1300;      // the gloss pass, then the print slides out
const P = 1200 + 3 * STEP + GLOSS + 1500; // ms per print

export function mountPrinting(root, { urls, onHome, homeLabel = 'Returning to home', secs = 10 }) {
  let timers = [], tick = null;
  const total = Math.max(1, urls.length);
  root.innerHTML = `
    <div class="printer" aria-hidden="true">
      <div class="pbox"><span class="slot"></span><span class="light pulse"></span></div>
      <div class="pout"><div class="sheet live" style="transform:translateY(-330px)"></div></div>
    </div>
    <div style="display:flex;flex-direction:column">
      <ol class="steps">
        <li class="on"><div class="top"><span class="mono">01</span><span class="nm">Sent to printer</span></div></li>
        <li><div class="top"><span class="mono">02</span><span class="nm">Printing <span class="mono" data-job></span></span></div>
          <div class="passes">${PASSES.map(([n, c]) => `<span data-c="${c}"><i></i>${n}</span>`).join('')}</div></li>
        <li><div class="top"><span class="mono">03</span><span class="nm">Ready to pick up</span></div></li>
      </ol>
      <button class="home-in hidden" data-home></button>
      <p class="pnote">About a minute per print on the SELPHY. Prints come out of the front.</p>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const steps = [...root.querySelectorAll('.steps li')];
  const live = $('.sheet.live'), pout = $('.pout'), light = $('.light');
  const passEls = [...root.querySelectorAll('.passes span')];
  const homeBtn = $('[data-home]');

  function fillSheet(el, url) {
    el.innerHTML = '';
    for (let i = 0; i < 6; i++) { const s = document.createElement('span'); s.className = 'ink'; el.append(s); }
    el.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
    el.style.gridTemplateRows = 'repeat(3, 84px) 1fr';
    if (url) { const img = document.createElement('img'); img.className = 'final'; img.src = url; img.alt = ''; el.append(img); }
    const sh = document.createElement('span'); sh.className = 'sheen'; el.append(sh);
  }
  const ink = (c) => live.querySelectorAll('.ink').forEach((s) => { s.style.backgroundColor = c; });
  const setStep = (n) => steps.forEach((li, i) => li.classList.toggle('on', i < n));
  const setPass = (n) => passEls.forEach((el, i) => {
    const c = el.dataset.c, i1 = i + 1;
    el.style.color = i1 === n ? '#121214' : i1 < n ? '#6a6a72' : '#9a9aa2';
    const dot = el.querySelector('i');
    dot.style.borderColor = c; dot.style.background = i1 <= n ? c : 'transparent';
    dot.classList.toggle('pulse', i1 === n);
  });
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));

  fillSheet(live, urls[0]);
  setPass(0);
  for (let j = 0; j < total; j++) {
    const base = DELAY + j * P;
    at(base - 1200, () => {
      fillSheet(live, urls[j]);
      live.style.animation = 'none';
      live.style.transition = 'transform 1s cubic-bezier(.2,.7,.3,1)';
      live.style.transform = 'translateY(-300px)';
      setStep(2); setPass(0);
      root.querySelector('[data-job]').textContent = total > 1 ? `${j + 1} of ${total}` : '';
    });
    at(base, () => { live.style.transition = 'none'; live.style.animation = `pass ${STEP / 1000}s linear infinite`; setPass(1); ink(BLOCKS[1]); });
    at(base + STEP, () => { setPass(2); ink(BLOCKS[2]); });
    at(base + 2 * STEP, () => { setPass(3); ink(BLOCKS[3]); });
    at(base + 3 * STEP, () => {
      setPass(4); ink(BLOCKS[4]);
      live.style.animation = `glossEject ${GLOSS / 1000}s linear forwards`;
      live.querySelector('.sheen').style.opacity = 1;
      const img = live.querySelector('img.final'); if (img) img.style.opacity = 1;
    });
    at(base + 3 * STEP + GLOSS * 0.6, () => { live.querySelector('.sheen').style.opacity = 0; });
    at(base + 3 * STEP + GLOSS + 300, () => {
      // drop this sheet on the pile
      const done = live.cloneNode(true);
      done.className = 'sheet landed';
      done.style.cssText = `--x:${['-6px', '10px', '-12px', '6px'][j % 4]};--r:${['-2deg', '2.5deg', '-3.5deg', '1.5deg'][j % 4]};z-index:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(3,84px) 1fr`;
      pout.insertBefore(done, live);
      live.style.animation = 'none'; live.style.transition = 'none'; live.style.transform = 'translateY(-330px)';
      if (j === total - 1) {
        setStep(3); setPass(5);
        light.classList.remove('pulse'); light.style.background = '#2f9e5b';
        at(1600, countdown);
      }
    });
  }
  function countdown() {
    let s = secs;
    homeBtn.classList.remove('hidden');
    const show = () => { homeBtn.textContent = `${homeLabel} in ${s}s`; };
    show();
    tick = setInterval(() => { s--; if (s <= 0) { stop(); onHome(); } else show(); }, 1000);
  }
  function stop() { timers.forEach(clearTimeout); timers = []; clearInterval(tick); }
  homeBtn.addEventListener('click', () => { stop(); onHome(); });
  return { stop };
}
