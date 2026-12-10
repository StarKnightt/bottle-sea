# Done

- **Live:** https://starknightt.github.io/bottle-sea/
- **Repo:** https://github.com/StarKnightt/bottle-sea
- **Film:** [`media/bottle-sea-film.mp4`](media/bottle-sea-film.mp4), 83 s, 1920×1080, 60 fps, with the page's
  own sound ([watch online](https://starknightt.github.io/bottle-sea/media/bottle-sea-film.mp4))
- **Stills:** the six `.jpg` files in [`media/`](media/)

## Run it

Open `index.html` in Chrome or Edge. That is the whole thing, in one file.

To work on it:

```
pnpm install
pnpm dev        # live development server
pnpm build      # rebuilds index.html, which GitHub Pages serves
pnpm video      # re-renders the film (about 25 min; needs ffmpeg with NVENC)
pnpm check      # screenshots measured against the reference photos
pnpm perf       # frame times
pnpm ui         # walks the page at desktop and phone sizes
pnpm gulls      # checks that no gull ever comes close enough to fill the lens
```

Press **Enter** to watch. Afterwards **WASD** or the arrows fly, drag looks around, and
**pull back to the windowsill** takes you out of the bottle again. `?hud=0` hides every bit of UI,
including the star toast.

## The polish pass

After the film was reviewed frame by frame:

- The hold on the bottle at the end is about 3 seconds instead of 8, and the camera keeps easing in.
- The empty stretch of sunset sea has a raft of gulls taking off and a fishing boat passing close.
- The room was rebuilt to look like a photograph: clock, window, curtain, sill and thick glass.
- The evening clouds are streaked and layered instead of puffy.
- The island tops are forest now, 7,600 trees.
- A flat white shape above the village turned out to be a gull 2 m from the lens. Now no gull anywhere
  in the film covers more than 6% of the frame, and `pnpm gulls` checks it.
- A white triangle that flashed in the corner just before the island appeared was the yacht's sail,
  passing under the climbing camera. The yacht now sails further off.

## What differs from the brief

- It runs 83 s instead of about 50, after the length cap was lifted.
- A waterfall with a rainbow, and a sea cave leading into a hidden lagoon, were added to the flight.

## Not tested

- A real phone. The phone layout and quality tier were only checked in an emulated viewport.
- Safari, Firefox, and any graphics card other than the RTX 4060.

## What I'd improve next

In order of how much each would close the gap to the target stills:

1. **Thicker air.** Cloud layers and sea haze between near and far, and cloud shadows moving over the water.
2. **More rushing past the lens** in the calm shots: the opening, the wide view of the waterfall, the lagoon.
3. **Better gulls and people.** A detailed gull could cut close across the lens again, which gave the
   flight more speed.
4. **Real shapes under the waterline** in the bottle: rocks and weed you can read when you look closely.
5. **Rock close up.** Finer detail on the lagoon walls, where it can look stretched.
6. **The waterfall as a real volume** of falling water, so it holds up from the side as well as the front.
7. **Trees up close.** They are flat cards of leaves, which shows in free flight.
8. **Moving clouds.** They are baked once at load.
