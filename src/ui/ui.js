// The few controls, bound to the markup in index.html.
const $ = (id) => document.getElementById(id);
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 4.500h4v15H6zM14 4.5h4v15h-4z"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4.500v-15L8 9zm12.200-1.600-1.2 1.200a4.800 4.8 0 0 1 0 6.800l1.2 1.200a6.500 6.500 0 0 0 0-9.2z"/></svg>',
  muted: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4.500v-15L8 9zm11.600.4-1.2 1.200 1.400 1.4-1.4 1.4 1.200 1.2 1.400-1.4 1.4 1.4 1.200-1.2-1.4-1.4 1.4-1.400-1.200-1.200-1.4 1.400z"/></svg>',
};
const SCREENS = ['loading', 'start', 'film', 'free'];

export function createUI() {
  const bar = $('loading').querySelector('i');
  const label = $('loading').querySelector('p');
  const mutes = [...document.querySelectorAll('.mute')];
  const poster = $('poster');
  const touch = matchMedia('(pointer: coarse)').matches;
  let current = 'loading';
  // "click to steer with the mouse", until the visitor has done it once
  const SEEN = 'bottle-sea:mouse-lock';
  let tip = !touch && 'requestPointerLock' in Element.prototype;
  try { tip &&= !localStorage.getItem(SEEN); } catch {}
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement) return;
    tip = false;
    try { localStorage.setItem(SEEN, '1'); } catch {}
  });

  const ui = {
    get screen() { return current; },
    loading(f, text) {
      bar.style.transform = `scaleX(${f})`;
      label.textContent = text;
    },
    show(name) {
      current = name;
      for (const s of SCREENS) $(s).hidden = s !== name;
      if (name !== 'loading') poster.classList.add('gone');
    },
    paused(p) {
      $('pause').innerHTML = p ? ICON.play : ICON.pause;
      $('pause').setAttribute('aria-label', p ? 'play' : 'pause');
    },
    muted(m) {
      for (const b of mutes) b.innerHTML = m ? ICON.muted : ICON.sound;
    },
    progress(t, length) {
      $('track').querySelector('i').style.transform = `scaleX(${Math.min(1, t / length)})`;
      $('clock').textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    },
    idle(yes) { $('film').classList.toggle('idle', yes); },
    /** Free flight: are we at the windowsill, has the pilot touched anything yet, and are the controls live? */
    flying(atWindow, moved, live) {
      $('locktip').hidden = !tip || !live;
      $('pull').textContent = atWindow ? 'dive back in' : 'pull back to the windowsill';
      const hint = atWindow
        ? 'the whole sea was in the bottle. dive back in and fly it yourself.'
        : touch ? 'left thumb flies · right thumb looks around' : 'drag to look · W A S D to fly · space and C for up and down · shift to go fast';
      if ($('hint').textContent !== hint) $('hint').textContent = hint;
      $('hint').classList.toggle('gone', !atWindow && moved);
      $('lift').classList.toggle('on', !atWindow);
    },
    bind(on) {
      const click = (id, fn) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); fn(); });
      click('play', on.watch);
      click('skip', on.fly);
      click('pause', on.toggle);
      click('tofree', on.fly);
      click('pull', on.pull);
      click('again', on.watch);
      for (const b of mutes) b.addEventListener('click', (e) => { e.currentTarget.blur(); on.mute(); });
      $('track').addEventListener('click', (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        on.seek((e.clientX - r.left) / r.width);
      });
      for (const [id, v] of [['up', 1], ['down', -1]]) {
        const b = $(id);
        b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); on.lift(v); });
        for (const type of ['pointerup', 'pointercancel']) b.addEventListener(type, () => on.lift(0));
      }
    },
  };
  ui.paused(false);
  ui.muted(false);
  return ui;
}

/** No WebGPU: play the recording instead. */
export function showFallback() {
  for (const s of [...SCREENS, 'view', 'poster']) $(s).hidden = true;
  const box = $('fallback');
  box.hidden = false;
  const video = box.querySelector('video');
  video.poster = $('poster').src;
  video.src = 'media/bottle-sea-film.mp4';
}

export function hideAll() {
  for (const s of [...SCREENS, 'poster']) $(s).hidden = true;
}
