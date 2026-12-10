# Bottle Sea

A drone flight over a turquoise sea, in a browser tab, built in three.js on WebGPU. It runs low and
fast at a wall of limestone cliffs, past a waterfall with a rainbow in its spray, through a sea cave
into a hidden lagoon, round a lighthouse, over the roofs of a fishing village and out across a golden
evening swell. Then it pulls back, and the whole sea turns out to be inside a glass bottle on a
windowsill. One take, 83 seconds, no cuts. The water, rock, forest, village, boats, birds, clouds,
glass, room and sound are all made in code. There are no image textures, 3D models or audio recordings
behind any of it.

![Low over the water at a sea arch, drops on the lens](media/01-arch.jpg)

*A frame from the film, which `tools/record.mjs` draws frame by frame from the running build.
Nothing in it is composited and nothing is retouched.*

<p align="center">
  <a href="https://starknightt.github.io/bottle-sea/"><img src="https://img.shields.io/badge/fly_it-live-e9b96b" alt="Fly it live"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-e9b96b" alt="MIT license"></a>
  <a href="https://github.com/StarKnightt/bottle-sea/stargazers"><img src="https://img.shields.io/github/stars/StarKnightt/bottle-sea?style=flat&color=e9b96b" alt="GitHub stars"></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/prasenx"><img src="https://raw.githubusercontent.com/StarKnightt/StarKnightt/main/assets/support/bmc-button.png" alt="Buy me a coffee" height="44"></a>&nbsp;&nbsp;<a href="https://github.com/sponsors/StarKnightt"><img src="https://raw.githubusercontent.com/StarKnightt/StarKnightt/main/assets/support/github-sponsor.svg" alt="Sponsor on GitHub" height="44"></a>
</p>

**Fly it: https://starknightt.github.io/bottle-sea/**

**Watch it: [the film, 83 seconds, 1080p60, with sound](https://starknightt.github.io/bottle-sea/media/bottle-sea-film.mp4)**

Press play to watch the film in real time with its sound. When it ends you are left at the
windowsill: dive back in and fly the drone yourself, and pull out to the room again whenever you
like.

**Read the brief it was built from: [PROMPT.md](PROMPT.md).**

It needs WebGPU, so use a current Chrome or Edge. It was built and tested in Chromium on an RTX
4060; Safari and other graphics cards have not been tried. A loading screen stays up while the island is raised and the shaders compile, about 6 to 8 seconds
on that card from a local copy. Phones get a lighter quality tier. A browser without WebGPU is shown
the recording instead.

## Running it locally

Open `index.html` in Chrome or Edge. It is a single self-contained file of about 1.3 MB that runs
straight from disk, with three.js bundled in.

To change it:

```
git clone https://github.com/StarKnightt/bottle-sea.git
cd bottle-sea
pnpm install
pnpm dev        # live development server
pnpm build      # rebuilds index.html
```

GitHub Pages serves the root `index.html` from `main`, so a change ships when the rebuilt file is
pushed. The build fails if the page references an external script or stylesheet.

![The waterfall off the cliff, with a rainbow in the spray](media/02-waterfall.jpg)

## The flight

| Time | What happens |
|---|---|
| 0:00 | Low and fast over turquoise shallows at the cliffs. Surf bursting on rocks, gulls, spray on the lens, a sea arch |
| 0:08 | The waterfall, pouring straight off the cliff into the sea, with mist and a rainbow |
| 0:19 | Into a sea cave, light coming down through holes in the roof |
| 0:29 | Out into a hidden lagoon: white sand, a skiff at anchor, sunbeams. Then up over the rim |
| 0:42 | Across the forest tops and a whip round the lighthouse |
| 0:50 | Down over terracotta roofs and along the quay, as the light turns gold |
| 1:00 | Skimming a long swell toward the low sun, and straight through the crest of one wave |
| 1:11 | A raft of gulls lifts off the water, and a fishing boat comes past with birds behind it |
| 1:12 | Up and back. The sky bends, an edge of glass appears, and the room is there around it |
| 1:20 | The bottle on the windowsill |

![The hidden lagoon](media/03-lagoon.jpg)

## Controls

| Key or action | What it does |
|---|---|
| **Enter** or the play button | Start the film |
| **Space**, or click the picture | Pause the film |
| The bar | Jump anywhere in the film |
| **fly** | Take over the drone from wherever the film is |
| **W** **A** **S** **D** or the arrows | Fly |
| Drag | Look around |
| **Space** / **E** and **C** / **Q** | Climb and descend |
| **Shift** and the mouse wheel | Faster, and set the cruising speed |
| **pull back to the windowsill** | Fly out of the bottle. The same button dives back in |
| The speaker button | Sound on and off |

On a touch screen the left thumb flies, the right thumb looks around, and two arrows climb and
descend.

| URL option | Effect |
|---|---|
| `hud=0` | No interface at all: just the film, looping |
| `cam=hero` | With `hud=0`, holds on one moment: `hero`, `arch`, `waterfall`, `cave`, `lagoon`, `lighthouse`, `village`, `waves`, `crest`, `bottle` or `motion` |
| `t=12.5` | Opens frozen on that second of the film |
| `q=low` / `high` / `film` | Forces a quality tier |

![The fishing village in the evening](media/04-village.jpg)

## What is in it

- **About 8,700 lines of JavaScript and WGSL** across 50 files in `src/`.
- **One island that fits in a bottle:** layered limestone cliffs, a sea arch and stacks, a 59 m
  waterfall, a tunnel cave, a fallen cavern with a lagoon in it, a headland and a harbour cove.
- **The sea:** a simulated wind sea with a long swell, turquoise over sand and deep blue off the
  shelf, foam where it breaks, light through the crests and a path of glitter to the sun.
- **A forest:** 7,600 evergreen crowns over the tops and slopes, in darker and brighter groves, with
  scrub on the ledges.
- **The village:** houses that are never quite alike, with sagging tiled roofs, peeling plaster,
  shutters left ajar, laundry, nets, market stalls, café tables, people, a church tower, a stone quay
  and wooden boats.
- **Living things:** gulls that flock and a few that cut across the view, umbrella pines, cypresses,
  wind-bent grass, ivy in the lagoon.
- **The room:** a bottle of thick green-edged glass with a cork and twine, on a worn oak sill by a
  deep painted window with a linen curtain, a walnut wall clock that keeps time, a garden and the sea
  out of focus outside, and dust turning in the sunlight.

## How it works

### One island, one take

The island is a signed distance function, meshed by surface nets in web workers, which also work out
how much sky every point can see (that is what makes the cave dark and the lagoon glow). The cave and
lagoon are voids carved out of the cliff. Everything that moves is a pure function of film time, so
any frame can be drawn on its own. That is why seeking works, and why the recorder can take as long
as it likes over each frame.

### The sea

A JONSWAP spectrum is time-evolved and inverse-FFT'd on the GPU in three cascades at different tile
sizes, so no repeat shows. The surface is a fan of rings under the drone. Colour comes from the depth
of the seabed below each pixel, with absorption, sand and caustics. Foam is remembered where the
surface folded and fades over a few seconds.

### The forest

Each tree crown is a handful of overlapping cards of leaves, painted in code, with the inner ones
shaded darker so it reads as a solid mass. The island is cut into 70 m patches that swap to a lighter
version away from the camera, and each crown casts a simple rounded shadow.

### Falls, cave light and the rainbow

The waterfall is a stream and a few overlapping veils, with the pattern laid out in seconds since
leaving the lip, so it stretches as it speeds up. All the veils share the same gaps, so it parts into
ribbons with wet rock showing between, and the wind pulls mist off its side. A half-resolution pass
marches the air: sunbeams that read the shadow map, mist at the foot of the falls, and a rainbow where
the geometry puts it, about 42 degrees from the point opposite the sun.

![Skimming the swell toward the low sun](media/05-sunset.jpg)

### Sky and light

Clouds are ray-marched once at load into two sky domes which the film blends between: fair-weather
cumulus for the afternoon, and for the evening high cirrus drawn out by the wind over a thin broken
layer lit from underneath. So they cost nothing per frame, and the water reflects exactly what is
overhead. Sun, sky, haze and exposure are one keyed track from clear afternoon through sunset to the
morning in the room. The frame gets motion blur, bloom, ACES tone mapping, 4x MSAA and a little lens
fringing and grain.

### The scale flip

There is no cut and no second scene. Every pixel's ray is traced against the shape of the bottle:
rays that miss see the room, rays that hit see the same sea that was just flown through, behind
glass. The pull-back starts with the bottle drawn sixteen times too big, around the camera and out of
sight, and shrinks it to its true size while the camera retreats. That is what bends the horizon and
brings an edge of glass into view.

The room is traced in the same shader. The window recess, the folds of the curtain and the clock are
real shapes, so they shift against each other as the camera moves, and the glass mirrors them. The
bottle has a wall with a thickness: the green builds up where you look along it, and the inner face
shows as a second line inside the outer one.

![The whole sea in a bottle on a windowsill](media/06-bottle.jpg)

### Sound without samples

Wind on the drone, swell, surf on the rocks, the roar of the falls, the echo of the cave, gulls,
drips, a church bell, an outboard engine, the ring of glass, room tone and a clock are all
synthesised with Web Audio and timed to the camera. The live page and the recording use the same
code.

## Performance

Headless Chromium at 1920×1080 on an RTX 4060, high tier, measured on 10 December 2026 with
`pnpm perf`. Each figure is the average time per frame over 60 frames starting at that point in the
film, after a short warm-up, with two frames in flight as in a browser. 60 fps allows 16.7 ms.

| Time | Moment | ms per frame |
|---|---|---:|
| 0:02 | Over the shallows | 8.4 |
| 0:12 | The waterfall | 7.9 |
| 0:19 | Toward the cave | 7.3 |
| 0:25 | In the cave | 7.2 |
| 0:31 | The lagoon | 7.0 |
| 0:44 | The forest tops | 5.8 |
| 0:52 | Over the village | 7.2 |
| 0:56 | The harbour | 6.6 |
| 1:10 | The golden swell | 4.6 |
| 1:13 | Rising off the sea | 6.2 |
| 1:17 | Out through the glass | 12.3 |
| 1:19 | The whole bottle | 9.5 |
| 1:22 | The windowsill | 9.4 |

If frames run long, the page lowers its render resolution, down to 55%, and raises it again when
there is room. The phone tier was checked in an emulated phone viewport on the same desktop GPU,
**not on a real phone**.

## What is not good enough yet

It was compared shot by shot with real photographs. These are the differences that are left:

- The air is flatter than in great drone footage. There is haze, mist at the falls and sunbeams, but
  no layers of cloud or sea fog between near and far.
- The forest reads as a canopy from the air. Right up close the trees are visibly flat cards of
  leaves.
- In the cave and lagoon, rock in the middle distance can look smooth and stretched.
- The waterfall is a few flat veils. Its ribbons and clumps convince from the front, less so from
  close in at a side angle.
- The village holds up from the drone's height. Up close the people are simple figures and the houses
  share a small set of shapes. The gulls are simple too, so they keep their distance: none ever
  covers more than 6% of the frame.
- Clouds are baked once at load, so they never drift or change shape.
- In the bottle, the rock seen from the side below the waterline is soft and smeared if you look
  closely.

## The film

`pnpm video` renders `media/bottle-sea-film.mp4` frame by frame from the page itself, with no screen
recording. Each frame is drawn at 3840×2160 as the average of four instants while the shutter is
open, scaled to 1920×1080 and encoded at 60 fps with NVENC. The soundtrack is rendered offline by the
same code that plays live. It takes about 25 minutes on a 4060, and works in 10-second segments, so
a run that is cut off carries on where it stopped.

## Tools

The capture and test tools drive the real build in headless Chromium and refuse to run on anything
but an NVIDIA GPU. They were written for Windows. Install their browser once with
`pnpm exec playwright install chromium`.

| Command | What it does |
|---|---|
| `pnpm check` | Screenshots from fixed moments, measured and set beside reference photos, in `.world-check/`. The photos are not in the repository |
| `pnpm perf` | Frame times at thirteen points in the film |
| `pnpm ui` | Walks the page at desktop and phone sizes and fails on any error |
| `pnpm gulls` | Follows every gull through the film and fails if one comes close enough to fill the lens. No GPU needed |
| `pnpm video` | Renders the film. Needs ffmpeg with NVENC on the PATH |
| `node tools/shot.mjs --t 11,55` | Quick screenshots at any film time |
| `node tools/audio-check.mjs` | Renders the soundtrack and reports its loudness |

## Layout

```
index.html      the built page, one self-contained file
src/
  main.js       boot, one frame from fully described conditions
  film/         timing, the camera's path, light over time, the recording path
  world/        the island, terrain workers, rock, village, boats, plants
  ocean/        the wave spectrum, FFT and water shading
  sky/          clouds, sky, haze
  fx/           spray, the waterfall, gulls, flecks, water on the lens
  reveal/       the bottle, the glass and the room
  post/         motion blur, light in the air, bloom, grade
  audio/        the synthesised soundtrack
  ui/           play, film controls, free flight
  core/         math, noise, shared uniforms
tools/          capture, check, timing and film scripts
media/          the pictures on this page and the film
```

## Zero assets

There is no `TextureLoader`, `GLTFLoader`, `RGBELoader`, `AudioLoader`, `fetch`, `XMLHttpRequest`,
`new Image` or `createImageBitmap` anywhere in `src/`. The one picture the page carries is its loading
screen, `src/ui/poster.jpg`, which is a frame it rendered itself. The pictures in `media/` are output
of the page, not input to it.

## How it was built

Claude Sonnet 5.5 built it in Claude Code from the brief in [PROMPT.md](PROMPT.md), using the
[world-taste](https://github.com/StarKnightt/world-taste) skill for art direction. The world is a
limestone island coast in a bottle. The direction went from "sunlit cliffside town" to "golden hour
coast", shot from a low drone, with the dials at realism 10, density 8 and life 8.

## Credits

Built with [three.js](https://threejs.org) (MIT), Vite and Playwright. `tools/world-check.mjs` is
from [world-taste](https://github.com/StarKnightt/world-taste) (MIT).

The reference photos were used only as local visual targets while building. They are not part of the
page, and `refs/` is not committed or shipped. All are from Wikimedia Commons (licence texts:
https://creativecommons.org/licenses/):

| Reference | Author | Licence |
|---|---|---|
| [Architello del Gargano, Vieste (FG)](https://commons.wikimedia.org/wiki/File:Architello_del_Gargano,_Vieste_%28FG%29.jpg) | Carmen Fiano | Public domain |
| [Lagos Ponta da Piedade (50510454771)](https://commons.wikimedia.org/wiki/File:Lagos_Ponta_da_Piedade_%2850510454771%29.jpg) | Ana Rey from Sevilla, España | CC BY-SA 2.0 |
| [Lagos Ponta da Piedade (50509744568)](https://commons.wikimedia.org/wiki/File:Lagos_Ponta_da_Piedade_%2850509744568%29.jpg) | Ana Rey from Sevilla, España | CC BY-SA 2.0 |
| [View from Farol do Cabo de São Vicente ^explore - Flickr - Carlos E...](https://commons.wikimedia.org/wiki/File:View_from_Farol_do_Cabo_de_S%C3%A3o_Vicente_%5Eexplore_-_Flickr_-_Carlos_Eduardo_Joos.jpg) | Carlos Eduardo Joos | CC BY 2.0 |
| [Rugged coastal landscape with sea stacks and sandy beach near Lagos...](https://commons.wikimedia.org/wiki/File:Rugged_coastal_landscape_with_sea_stacks_and_sandy_beach_near_Lagos,_Faro,_Portugal,_February_2025_%2854453549510%29.jpg) | Sergei Gussev | CC BY 2.0 |
| [View of Rovinj (Rovigno) - Istria](https://commons.wikimedia.org/wiki/File:View_of_Rovinj_%28Rovigno%29_-_Istria.jpg) | Terragio67 | CC BY-SA 4.0 |
| [Boats in Rovinj (43682081675)](https://commons.wikimedia.org/wiki/File:Boats_in_Rovinj_%2843682081675%29.jpg) | Mateusz Kamiński from Gdańsk, Poland | CC BY 2.0 |
| [Lighthouse DSC 3846 - Cape Forchu Lighthouse (2435601845)](https://commons.wikimedia.org/wiki/File:Lighthouse_DSC_3846_-_Cape_Forchu_Lighthouse_%282435601845%29.jpg) | Dennis G. Jarvis | CC BY-SA 2.0 |
| [Farol Ponta da Piedade 02](https://commons.wikimedia.org/wiki/File:Farol_Ponta_da_Piedade_02.jpg) | Tony Bowden | CC BY-SA 2.0 |
| [Rubjerg Knude Fyr, Hjørring, Denmark, 1807072202, ako](https://commons.wikimedia.org/wiki/File:Rubjerg_Knude_Fyr,_Hj%C3%B8rring,_Denmark,_1807072202,_ako.jpg) | Ansgar Koreng | CC BY-SA 4.0 |
| [Flickr - ronsaunders47 - Traditonal Greek fishing boat..](https://commons.wikimedia.org/wiki/File:Flickr_-_ronsaunders47_-_Traditonal_Greek_fishing_boat...jpg) | Ronald Saunders from Warrington, UK | CC BY-SA 2.0 |
| [Sunset in Jazan](https://commons.wikimedia.org/wiki/File:Sunset_in_Jazan.jpg) | MrJoker07 | CC BY-SA 3.0 |
| [Norderney, Strand, Sonnenuntergang -- 2025 -- 9089](https://commons.wikimedia.org/wiki/File:Norderney,_Strand,_Sonnenuntergang_--_2025_--_9089.jpg) | Dietmar Rabich | CC BY-SA 4.0 |
| [Kühlungsborn, Blick von der Seebrücke -- 2024 -- 4923](https://commons.wikimedia.org/wiki/File:K%C3%BChlungsborn,_Blick_von_der_Seebr%C3%BCcke_--_2024_--_4923.jpg) | Dietmar Rabich | CC BY-SA 4.0 |
| [DSC 7757 Golden sun dips toward the horizon casting a shimmering pa...](https://commons.wikimedia.org/wiki/File:DSC_7757_Golden_sun_dips_toward_the_horizon_casting_a_shimmering_path_across_calm_waters_as_evening_settles_over_a_quiet_shoreline.jpg) | PattayaPatrol | CC BY-SA 4.0 |
| [Wailea, Maui - green wave cresting, backlit by sunset - panoramio](https://commons.wikimedia.org/wiki/File:Wailea,_Maui_-_green_wave_cresting,_backlit_by_sunset_-_panoramio.jpg) | nick hoke | CC BY 3.0 |
| [Nelson's Ship in a Bottle 03](https://commons.wikimedia.org/wiki/File:Nelson%27s_Ship_in_a_Bottle_03.jpg) | Photograph by Mike Peel ( www.mikepeel.net ). | CC BY-SA 4.0 |
| [Ship in a bottle - geograph.org.uk - 2273412](https://commons.wikimedia.org/wiki/File:Ship_in_a_bottle_-_geograph.org.uk_-_2273412.jpg) | Steve Fareham | CC BY-SA 2.0 |
| [Ship in a Bottle - geograph.org.uk - 2030419](https://commons.wikimedia.org/wiki/File:Ship_in_a_Bottle_-_geograph.org.uk_-_2030419.jpg) | Colin Smith | CC BY-SA 2.0 |
| [DFC 2281 Two small potted cacti with rounded clustered forms sit si...](https://commons.wikimedia.org/wiki/File:DFC_2281_Two_small_potted_cacti_with_rounded_clustered_forms_sit_side_by_side_on_a_windowsill_a_calm_seaside_view_blurred_in_the_background.jpg) | PattayaPatrol | CC BY-SA 4.0 |
| [McWay Falls Big Sur May 2011 002](https://commons.wikimedia.org/wiki/File:McWay_Falls_Big_Sur_May_2011_002.jpg) | King of Hearts | CC BY-SA 3.0 |
| [McWay Falls Big Sur May 2011 005](https://commons.wikimedia.org/wiki/File:McWay_Falls_Big_Sur_May_2011_005.jpg) | King of Hearts | CC BY-SA 3.0 |
| [Skógafoss waterfall (351866780)](https://commons.wikimedia.org/wiki/File:Sk%C3%B3gafoss_waterfall_%28351866780%29.jpg) | big-ashb | CC BY 2.0 |
| [Rainbow and Maid of the Mist, Horseshoe Falls, Niagara Falls, Ontar...](https://commons.wikimedia.org/wiki/File:Rainbow_and_Maid_of_the_Mist,_Horseshoe_Falls,_Niagara_Falls,_Ontario_%2829951130646%29.jpg) | Ken Lund from Reno, Nevada, USA | CC BY-SA 2.0 |
| [Double Rainbow at the Base of Vernal Fall along Mist Trail](https://commons.wikimedia.org/wiki/File:Double_Rainbow_at_the_Base_of_Vernal_Fall_along_Mist_Trail.jpg) | Wing-Chi Poon | CC BY-SA 2.5 |
| [02-05-2017 Sea cave near Praia de Benagil](https://commons.wikimedia.org/wiki/File:02-05-2017_Sea_cave_near_Praia_de_Benagil.JPG) | Kolforn | CC BY-SA 4.0 |
| [02-05-2017 Algar de Benagil (4)](https://commons.wikimedia.org/wiki/File:02-05-2017_Algar_de_Benagil_%284%29.JPG) | Kolforn | CC BY-SA 4.0 |
| [Melissani Lake Opening (239336679)](https://commons.wikimedia.org/wiki/File:Melissani_Lake_Opening_%28239336679%29.jpeg) | Georgios Liakopoulos | CC BY-SA 3.0 |
| [Melissani Cave, Kefalonia 10-2003](https://commons.wikimedia.org/wiki/File:Melissani_Cave,_Kefalonia_10-2003.jpg) | Dan Taylor from London, UK | CC BY 2.0 |
| [Lake-Melissani](https://commons.wikimedia.org/wiki/File:Lake-Melissani.JPG) | No machine-readable author provided. Christos Vittoratos assumed | Public domain |
| [LakeMelisani 03](https://commons.wikimedia.org/wiki/File:LakeMelisani_03.JPG) | BozhenaTelepko | CC BY-SA 4.0 |
| [En-Vau calanque 10](https://commons.wikimedia.org/wiki/File:En-Vau_calanque_10.jpg) | kallerna | CC BY-SA 4.0 |
| [Vintage railway station clock](https://commons.wikimedia.org/wiki/File:Vintage_railway_station_clock.jpg) | © 2009 K. Krallis (SV1XV) | CC BY-SA 3.0 |
| [The new year represents opportunity... a scene looking out a window (4235202025)](https://commons.wikimedia.org/wiki/File:2010-01-01-_The_new_year_represents_opportunity._Make_a_photo_of_a_scene_looking_out_a_window._-ds47_(4235202025).jpg) | cogdogblog | CC BY 2.0 |
| [Vase, Schoolroom, Glessner House](https://commons.wikimedia.org/wiki/File:Vase,_Schoolroom,_Glessner_House,_Prairie_Avenue_and_18th_Street,_Near_South_Side,_Chicago,_IL_-_54202907475.jpg) | w_lemay | CC BY-SA 2.0 |
| [DSC 9004 Sunset glow spilling over the ocean...](https://commons.wikimedia.org/wiki/File:DSC_9004_Sunset_glow_spilling_over_the_ocean_as_the_sun_dips_behind_the_horizon_beside_a_seaside_deck.jpg) | PattayaPatrol | CC BY-SA 4.0 |
| [2021-10-24 Cirrus clouds near sunset](https://commons.wikimedia.org/wiki/File:2021-10-24_18_31_04_Cirrus_clouds_near_sunset_viewed_from_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg) | Famartin | CC BY-SA 4.0 |
| [2021-10-22 Cirrus clouds near sunset](https://commons.wikimedia.org/wiki/File:2021-10-22_18_30_13_Cirrus_clouds_near_sunset_viewed_from_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg) | Famartin | CC BY-SA 4.0 |
| [Starr 040301-0095 aerial photograph of Maui](https://commons.wikimedia.org/wiki/File:Starr_040301-0095_aerial_photograph_of_Maui.jpg) | Forest & Kim Starr | CC BY 3.0 |
| [Aleppo Pines forest, Pinet, Hérault](https://commons.wikimedia.org/wiki/File:Aleppo_Pines_forest,_Pinet,_H%C3%A9rault.jpg) | Christian Ferrer | CC BY-SA 3.0 |
| [Aleppo Pine and the sandspit, Sète](https://commons.wikimedia.org/wiki/File:Aleppo_Pine_and_the_sandspit,_S%C3%A8te.jpg) | Christian Ferrer | CC BY-SA 3.0 |

## Licence

MIT. See [LICENSE](LICENSE).

Built by [Prasenjit Nayak](https://prasen.dev) ([@prasenx](https://x.com/prasenx)).
