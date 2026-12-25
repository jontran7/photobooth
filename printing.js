// The "printing" screen from the design: a paper sheet feeds through a SELPHY in yellow,
// magenta, cyan and gloss passes, lands on a pile, then counts down back to the start.
// The real print goes out over AirPrint; this shows roughly what the SELPHY is doing.
const PASSES = [['yellow', '#e0b300'], ['magenta', '#c8327a'], ['cyan', '#1593b8'], ['gloss coat', '#9a978f']];
// the sheet's tint after each pass: paper, + yellow, + magenta, + cyan (a cool grey-blue), gloss
const BLOCKS = ['#fbfaf7', '#f5e7a1', '#efc0ab', '#c3d6d9', '#e4e1d9'];
// Timed to feel like the real SELPHY: about 20 s before the paper moves, then about 8 s
// for each colour pass with a 1.5 s pause between colours, then the gloss coat and eject.
const DELAY = 20000;            // from "Sent to printer" to the first pass
const PASS = 8000;              // one colour pass (yellow, magenta, cyan)
const GAP = 1500;               // the paper rests while the next colour gets ready
const STEP = PASS + GAP;
const GLOSS = 10000;            // the gloss pass, then the print slides out
const FEED = 4300;              // a blank sheet slides into the tray, then gets pulled up into the printer
const P = FEED + 1200 + 3 * STEP + GLOSS + 1500; // ms per print

export function mountPrinting(root, { urls, onHome, homeLabel = 'Returning to home', secs = 10 }) {
  let timers = [], tick = null;
  const total = Math.max(1, urls.length);
  root.innerHTML = `
    <div class="printer" aria-hidden="true">
      <div class="pbox"><img class="pillo" src="doodles/printer.svg" alt=""><span class="rings"><span class="ring"></span><span class="ring"></span></span><span class="slot"></span><span class="light pulse"></span></div>
      <div class="sending"><span class="sdot"></span><span class="sdot"></span><span class="sdot"></span><span class="sdot"></span><span class="sdot"></span><span class="sdot"></span><img class="sphone" src="doodles/phone.svg" alt=""></div>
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
      <p class="pnote">Takes about a minute for each print.</p>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const steps = [...root.querySelectorAll('.steps li')];
  const live = $('.sheet.live'), pout = $('.pout'), light = $('.light'), printer = $('.printer');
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
  // ms: how long the colour takes to build up on the sheet
  const ink = (c, ms = 1500) => live.querySelectorAll('.ink').forEach((s) => { s.style.transition = `background-color ${ms}ms linear`; s.style.backgroundColor = c; });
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
  // While the job travels to the SELPHY: dots stream up from a little iPad into the printer.
  // As the paper loads: the printer hums, rings pulse out and a glow sweeps the slot, until the first pass.
  printer.classList.add('is-sending');
  for (let j = 0; j < total; j++) {
    const base = DELAY + j * P;
    const feed = base - 1200 - FEED;
    // a blank sheet slides up into the paper tray from below...
    at(feed, () => {
      printer.classList.remove('is-sending');
      printer.classList.remove('is-settling');
      printer.classList.add('is-waking');
      fillSheet(live, urls[j]);
      live.style.animation = 'none';
      live.style.transition = 'none';
      live.style.opacity = 0;
      live.style.transform = 'translateY(60px)';
      void live.offsetWidth; // apply the start position before it moves
      live.style.transition = 'opacity .4s ease, transform 1.1s cubic-bezier(.2,.7,.3,1)';
      live.style.opacity = 1;
      live.style.transform = 'translateY(-150px)';
    });
    // ...the rollers grab it with a small nudge...
    at(feed + 1900, () => { live.style.transition = 'transform .5s ease-out'; live.style.transform = 'translateY(-185px)'; });
    // ...and pull it all the way in
    at(feed + 2700, () => { live.style.transition = 'transform 1.4s cubic-bezier(.5,0,.75,0)'; live.style.transform = 'translateY(-330px)'; });
    at(base - 1200, () => {
      live.style.animation = 'none';
      live.style.transition = 'transform 1s cubic-bezier(.2,.7,.3,1)';
      live.style.transform = 'translateY(-300px)';
      setStep(2); setPass(0);
      root.querySelector('[data-job]').textContent = total > 1 ? `${j + 1} of ${total}` : '';
    });
    // yellow, magenta, cyan: one slow pass each, then a short rest while the ink changes
    for (let k = 0; k < 3; k++) {
      at(base + k * STEP, () => {
        if (k === 0) { // the paper is in: printing starts, and the waking-up rings and glow fade out
          printer.classList.replace('is-waking', 'is-settling');
          setTimeout(() => printer.classList.remove('is-settling'), 1200);
        }
        live.style.transition = 'none';
        // a different keyframes name for each pass, so Safari always replays the move
        live.style.animation = `pass${k + 1} ${PASS / 1000}s linear 1 both`;
        setPass(k + 1);
        // the colour builds up on the sheet while it passes through
        ink(BLOCKS[k + 1], PASS * 0.9);
      });
      at(base + k * STEP + PASS, () => { live.style.animation = 'none'; live.style.transform = 'translateY(-300px)'; });
    }
    at(base + 3 * STEP, () => {
      setPass(4);
      live.style.animation = `glossEject ${GLOSS / 1000}s linear forwards`;
      live.querySelector('.sheen').style.opacity = 1;
    });
    // the cyan tint stays until the sheet is back inside for the gloss, then the photo shows
    at(base + 3 * STEP + GLOSS * 0.35, () => {
      ink(BLOCKS[4]);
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
    root.querySelector('.pnote')?.classList.add('hidden'); // the note goes once "Returning to home" shows
    const show = () => { homeBtn.textContent = `${homeLabel} in ${s}s`; };
    show();
    tick = setInterval(() => { s--; if (s <= 0) { stop(); onHome(); } else show(); }, 1000);
  }
  function stop() { timers.forEach(clearTimeout); timers = []; clearInterval(tick); }
  homeBtn.addEventListener('click', () => { stop(); onHome(); });
  return { stop };
}
