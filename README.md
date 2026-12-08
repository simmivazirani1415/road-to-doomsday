# Road to Doomsday

An unofficial, fan-made scroll story for **Avengers: Doomsday** (in cinemas Dec 18, 2026).
Ride the Sacred Timeline from *Iron Man* (2008), watch it break after *Endgame*, fall through a portal for
each branch universe, fly a 3D starmap of every title, and hold the timelines together before they collide.

Built with three.js, Lenis smooth scroll and MediaPipe hand tracking. No build step: it is a static site.

> Not affiliated with or endorsed by Marvel, Disney or Sony. No studio logos, posters or footage are used.
> Character and title names are used only to describe the films. Portal clips are original AI-generated
> footage with anonymous silhouettes.

## Control it with your hands

Press **Hand control** in the top-right corner and allow the camera. A coach panel shows the gestures that work in the chapter you are in.
Video stays on your device: frames go to the hand model running in your browser and nowhere else.

| Gesture | What it does | Where |
|---|---|---|
| Point | Aim the cursor | Everywhere |
| Pinch | Go through the portal: dive into the star you point at, or on to the next film, universe or chapter | Everywhere |
| Close an open hand (grab) | Click what you point at: Watch, Open case file, any button | Everywhere |
| Open palm, move up or down | Move forward or back through time (scroll) | Everywhere; inside a case file, it scrolls the file |
| Swipe left or right | Next or previous film on the timeline, universe in the portals, or case file | Timeline, portals, case file, elsewhere: chapter |
| Raise an open hand | Step onto the timeline | Landing |
| Pull two fists apart | Break the Sacred Timeline (Nexus event) | End of the timeline, Nexus |
| Hold a fist (1.6 s) | Prune: close the case file, or go back a chapter | Everywhere |
| Thumbs up | Stamp a title into your watch path; at the end, copy the path | Case file, portals, exit |
| Twist your hand | Turn the multiverse | Starmap |
| Pinch with both hands, spread or squeeze | Zoom the multiverse | Starmap |
| Clap | Trigger an incursion: crossovers light up | Starmap, Convergence |
| Both hands wide, hold | Hold every timeline together | Convergence |

Two hands can belong to two people, so two people can play together.
Mouse, touch and keyboard work everywhere too.

Hand control needs a secure page (HTTPS or `localhost`) and camera permission.

## Run it locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Publish with GitHub Pages

In the repository, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**,
then pick `main` and `/ (root)`. The site appears at `https://<user>.github.io/road-to-doomsday/` (HTTPS, so the camera works).

## What's inside

| Path | What |
|---|---|
| `index.html`, `style.css` | Page and design system |
| `app.js` | Scene, scroll choreography, chapters, case files, watch path |
| `tunnel.js` | Portal tunnel shader: one motif per universe theme |
| `hands.js` | Gesture engine on MediaPipe Hand Landmarker |
| `data.js` | Titles, universes, themes, why each one matters |
| `media/T01–T10.mp4` | Portal transition clips, scrubbed by scroll |
| `vendor/` | three.js r170, Lenis 1.1.20, MediaPipe Tasks Vision 0.10.18 and its hand model, self-hosted |
| `fonts/` | Archivo, Geist Mono, Instrument Serif, Cinzel, UnifrakturMaguntia |

## Credits and licences

- three.js: MIT
- Lenis (darkroom.engineering): MIT
- MediaPipe Tasks Vision and the Hand Landmarker model (Google): Apache-2.0, see `vendor/mediapipe/NOTICE.txt`
- Fonts: Archivo, Geist Mono, Instrument Serif, Cinzel and UnifrakturMaguntia, all SIL Open Font License 1.1
- "Watch" links search JustWatch; "Trailer" links search YouTube
