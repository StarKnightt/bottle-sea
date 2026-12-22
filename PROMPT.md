Before you start: install the skill this prompt uses with `npx -y skills add StarKnightt/world-taste -y`, then read its SKILL.md and follow it.

﻿first, reply with just your reasoning effort number, nothing else. then do the task below.

build "bottle sea": a world you fly through in the browser with three.js, that looks like real drone footage, and ends with a reveal: the whole ocean was inside a glass bottle on a windowsill.

the most important thing: for the first 40 seconds people must believe this is real footage shot from a drone. photoreal water, cliffs, light and clouds. not stylized, not cartoon, not "game graphics". then in the last 10 seconds the camera pulls back and the scale flips.

the film (one continuous take, no cuts, about 50 s):
- 0-12 s: fast low drone flight over a turquoise sea toward huge sunlit cliffs, waves breaking white on the rocks, seabirds, spray. this first second must already stop the scroll.
- 12-25 s: around the headland to a white-and-red lighthouse and a small fishing village of white houses with terracotta roofs, a few boats in the harbour, golden-hour light.
- 25-40 s: drop down skimming just above long golden waves toward the low sun, spray and glitter on the water, the camera tilting through a wave crest.
- 40-50 s: the camera rises and keeps pulling back... the sky and horizon curve, a thin edge of glass appears, and we see the whole sea (cliffs, lighthouse, village, boats, all of it, tiny) sealed inside a clear glass bottle with a cork, lying on a wooden windowsill in a quiet room, morning light through the window. hold on that for 2-3 s. end.
- something new must appear every 3-4 seconds. never hold a shot where nothing happens.
- the pull-back must be one smooth unbroken move. the sea inside the bottle must be the same world we just flew through (same cliffs, same lighthouse), so the scale change is real, not a cut or a fade.

the look:
- bright and warm: turquoise and deep blue water, white foam, sunlit rock, blue sky with soft clouds, golden hour later. never dark or moody.
- real ocean physics look: spectral waves, foam, subsurface colour in the shallows, sun glitter, spray, aerial perspective and haze in the distance.
- the room at the end: real glass (refraction, reflections, thick glass at the base), a cork, worn wooden sill, soft daylight, a little dust in the light.

the play (the page, not only the film):
- press play to watch the film in real time. after it ends, free-fly mode: fly the drone around inside the bottle, and a button to pull back out to the windowsill anytime.
- sounds made in code: wind on the drone, waves and surf on the cliffs, gulls, then the room going quiet with a soft clock tick at the reveal.

github repo name: StarKnightt/bottle-sea
rules:
- everything procedural or code-made. no downloaded models, textures or audio unless free with a clear license.
- use my world-taste skill fully (github.com/StarKnightt/world-taste): read SKILL.md and its references first, pick the closest art direction, plan the camera shots, then pull 10-20 real reference photos in total with refs.mjs (about 4-5 per shot: drone over turquoise sea and cliffs, lighthouse and fishing village at golden hour, low over waves at sunset, ship/sea in a bottle on a windowsill), look at every one and keep only true matches. after every big change run world-check against those photos and go through the slop list. don't ship anything that hasn't passed the check against the real photos.
- also use the installed skills that fit: threejs-spectral-ocean, threejs-water-optics, threejs-volumetric-clouds, threejs-atmosphere-aerial-perspective, threejs-exposure-color-grading, threejs-camera-direction.
- the page runs at 60fps on an rtx 4060 and works on phone. the film recording can use heavier settings than real time (more samples, higher-res water and shadows, motion blur), since it is rendered frame by frame.
- the first frame must already be beautiful.
- copy the <!-- star-toast --> script block from the end of index.html in F:\sky-islands into this page's index.html, with the repo name changed. keep a ?hud=0 recording mode that hides all UI including it.
- i'm away and can't answer questions. make your own calls and keep going until it's done. if the power goes out you'll be stopped: keep PROGRESS.md up to date with the exact next step.
- when it's done: render the full film with your own frame-by-frame recorder (?hud=0, 1920x1080 60fps, with the page's own sound) to media/bottle-sea-film.mp4, plus 4-5 stills of the best moments. write a README in the same style as github.com/StarKnightt/golden-line (read it first), with screenshots. push it to a new public github repo (name above) with github pages on. leave a DONE.md with the live link, run instructions and what you'd improve next.
