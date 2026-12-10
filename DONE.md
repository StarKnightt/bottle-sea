# Done

- **Live:** https://starknightt.github.io/bottle-sea/
- **Repo:** https://github.com/StarKnightt/bottle-sea
- **Film:** [`media/bottle-sea-film.mp4`](media/bottle-sea-film.mp4), 89 s, 1920×1080, 60 fps, with the page's
  own sound ([watch online](https://starknightt.github.io/bottle-sea/media/bottle-sea-film.mp4))
- **Stills:** the six `.jpg` files in [`media/`](media/)

## Run it

Open `index.html` in Chrome or Edge. That is the whole thing, in one file.

To work on it:

```
pnpm install
pnpm dev        # live development server
pnpm build      # rebuilds index.html, which GitHub Pages serves
pnpm video      # re-renders the film (about 30 min; needs ffmpeg with NVENC)
pnpm check      # screenshots measured against the reference photos
pnpm perf       # frame times
pnpm ui         # walks the page at desktop and phone sizes
```

Press **Enter** to watch. Afterwards **WASD** or the arrows fly, drag looks around, and
**pull back to the windowsill** takes you out of the bottle again. `?hud=0` hides every bit of UI,
including the star toast.

## What differs from the brief

- It runs 89 s instead of about 50, after the length cap was lifted.
- A waterfall with a rainbow, and a sea cave leading into a hidden lagoon, were added to the flight.

## Not tested

- A real phone. The phone layout and quality tier were only checked in an emulated viewport.
- Safari, Firefox, and any graphics card other than the RTX 4060.

## What I'd improve next

In order of how much each would close the gap to the target stills:

1. **Vegetation.** Real canopy on the cliff tops and gullies. This is the biggest difference: theirs is
   forest filling the frame, ours is shrubs on bare rock.
2. **Thicker air.** Cloud layers and sea haze between near and far, and cloud shadows moving over the water.
3. **More rushing past the lens** in the calm shots: the opening, the wide view of the waterfall, the lagoon.
4. **Rock close up.** Finer detail on the lagoon walls, where it can look stretched.
5. **The waterfall as a real volume** of falling water, so it holds up from the side as well as the front.
6. **People and houses** with more shape, for free flight at street level.
7. **Moving clouds.** They are baked once at load.
