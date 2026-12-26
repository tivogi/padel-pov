# Design

**Idea: from the stand to the court.** The court is the interface. Blue turf, glass, wire mesh and dusk light. There is no panel around it.

## What people should feel

First, "I know this place". Then the flight, and a small shock: the ball comes at you.

## Signature

One movement. Touch a player and time stops while the camera leaves the stand, goes over the glass and settles in that player's eyes. Then the point goes on.

## Tokens

`design/tokens.css` holds them. Contrast was measured on the page.

| Name | Value | Meaning |
|---|---|---|
| Turf | `#2456BF` | The court |
| Line | `#F5F7F2` | Lines, net tape, text on dark |
| Ball | `#D6F24B` | The ball and what is active: a control, who serves, who wins |
| Glass | `#A9D3D8` | Walls |
| Frame | `#1B2A3A` | Metal, labels, text on light |
| Dusk | `#F0A07F` | Sky and surroundings |

**Type.** Saira: wide for the title on the board, normal for text.

## Layout

The first thing on screen is **what the camera saw**: the real place of the camera, and four flat paper figures with a dot at each joint, one pair light and the other dark. That explains the computer vision without a paragraph. When the camera loses a player, only the outline stays. The title is on a board in front of the court, where a real one has its advertising, and never touches a foot.

Everything else lives in one dark desk under the court: what is happening, who is looking, and the line of time. That line is the drawing of the rally itself, a zigzag that crosses the net with the name of each stroke and, at the end, a mark that says "Point". The ground before the serve and after the point is darker: the rally is not on there. Nothing covers the court except the four labels and a small box with the point, the explanation and the language. On a phone that box becomes a bar above the court. The desk takes the room its words need and the court gets the rest, so no control ever leaves the screen, also with letters twice as large.

Each point is called by what happens in it, read from its own file: "7 shots, a smash ends it". The four labels are placed together, clear of each other, of the ball and of the title. While the point plays they only show the name; stopped, also the distance to the net.

## The two ends of a point

**The serve.** The videos begin only a moment before it, between 0.4 and 1.4 seconds. Nothing earlier exists, so nothing is made up: the first real picture waits, still, for a second and a half, and then runs at its own speed. Meanwhile the page says "Player 1 serves", paints that player and label yellow, and a ring closes around their feet. From somebody's eyes a dark board says the same, and the view turns from the net to the server.

**The point.** The ball does not freeze when the point is won. At that moment the board of the title turns yellow from left to right, "Point to players 3 and 4", and the two winners and the ground around their feet turn yellow with it. From somebody's eyes the board of the court is behind the glass, so the same board rises over the desk. It reads with no sound. The ball goes on for two and a half seconds, by physics: it bounces, rolls and slows down while the eyes follow it, and the desk says why the point was won and that from there on the ball moves by physics. Only then does the replay stop.

Both are a function of the moment and not of what was pressed before: going back takes the board back too.

## Motion

| What moves | Why | How |
|---|---|---|
| Camera flight | It is the whole idea: dots gain depth and become people | 1.8 s, slow at both ends, with time stopped |
| Head | Follows the ball as a person would | Ignores small moves, at most 120° per second. At one's own hits it steps back 65 cm, and up to 90 when the ball is hit behind the shoulder, so the ball stays in the picture |
| Ring on the floor or the glass | Shows where the ball touched | Grows and fades where it happened |
| Your own hit | You feel it is yours | Time holds for 70 milliseconds |
| Board of the point | Says who won | Fills from left to right in 0.35 s |
| Ring around the feet | Who serves, who won | It closes on the server and opens around the winners |

It needs no animation library: the flight is a function of time next to the render loop.

**Less movement:** the point starts still, a short blink replaces the flight, the eyes keep one direction, and boards and rings appear without growing.

## Sound

Off until someone asks for it, with the button or the M key. In somebody's eyes the button has a border and flashes twice, until it is pressed once. Browsers only allow sound after a press, and so does this page.

There are no recordings. `web/src/impact.ts` works out each blow sample by sample: a set of modes, each one a frequency and how fast it dies, pushed for as long as the ball stays in contact. A faster ball stays less time, so it sounds brighter and louder. Every hit is a little different from the one before, and the same hit is always the same.

| What | How it is made |
|---|---|
| Glass | A pane of toughened glass, 2 by 3 metres and 12 mm thick, held by its four sides. Its hundreds of modes come from the thin plate equation, and the place of the blow decides which ones sound. The rubber of the frame takes the ringing out. On top, a dry tick and a few knocks of the frame |
| Racket | A few modes between 200 and 3,400 Hz that die in hundredths of a second, strongest around 800 and 1,000 Hz |
| Floor | A low thud, the shell of the ball and a breath of sand |
| Mesh | Wires out of tune with each other that go on touching for a third of a second. It is glass or mesh by where the ball hit |
| Net | Cloth, almost nothing |
| People | Sixty pairs of hands when the point is won, and voices so low that they are only noticed when they stop |

Measured on the files that `node e2e/sounds.ts <folder>` writes, one blow of each kind at a usual speed. The centre is the middle of the energy, and the times say how long it takes to be 20 and 40 decibels softer. The level is the loudest 30 milliseconds, under the most that a speaker can say.

| Blow | Speed | Centre | Half of the energy | -20 dB | -40 dB | Level |
|---|---|---|---|---|---|---|
| Glass | 9 m/s | 489 Hz | 276 to 566 Hz | 55 ms | 120 ms | -20.8 dB |
| Racket | 20 m/s | 713 Hz | 422 to 976 Hz | 15 ms | 30 ms | -20.6 dB |
| Smash | 34 m/s | 886 Hz | 686 to 1,034 Hz | 15 ms | 30 ms | -16.6 dB |
| Floor | 7 m/s | 286 Hz | 94 to 378 Hz | 25 ms | 40 ms | -30.2 dB |
| Mesh | 8 m/s | 980 Hz | 504 to 1,231 Hz | 165 ms | 350 ms | -25.4 dB |
| Net | 14 m/s | 1,071 Hz | 261 to 1,592 Hz | 55 ms | 110 ms | -30.5 dB |

These numbers say that each sound has the pitch, the length and the loudness that were wanted. They do not say that it sounds real: that takes ears.

Each sound comes from its place, through a head model, and gets softer with the distance, but less than outdoors. One's own racket is closer and fuller. Four early echoes and half a second of air make the court.

What is published and what is not:

- [Piana and others](https://doi.org/10.3280/ria2-2025oa21012) (2025) measured an outdoor court with glass of 12 mm. The blow of a racket is broadband and dry, its direct sound fits in about 30 milliseconds and the loudest bands are around 800 to 1,000 Hz. The racket was set to that. They also write that glass sounds louder and sharper than other walls and that sand softens the bounce.
- No published measurement of how a padel pane rings was found. Its frequencies come from the size and the thickness. How fast they die, the frame, the mesh, the floor and the net are judgement.

On 2026-12-23 it ran at 60 frames per second on a Radeon RX 580, at 1440 by 900. The crowd, the bodies and the labels were redrawn a day later and that has not been measured again. A slower card gets fewer pixels, not fewer frames.

## States

Loading, stand, who serves, flight, eyes, slow motion, point won, end of the replay, player lost for a moment (the desk says so), point that did not load (with a button to try again), no 3D (a picture and the reason), no JavaScript.

## References

| Reference | What we took | What we left |
|---|---|---|
| Real padel courts at dusk | Long shadows of the mesh, lamp posts, warm sky against blue turf | Brands |
| Television replays in ball sports | One question per replay | Glossy graphics |
| Corner marks of object detectors | They tell people a machine is looking | Labels with percentages |
| Flat-colour sports posters | Few planes of colour, recognisable from afar | Realistic textures |

## Do not

A glass panel over the scene, a heat map as the main view, neon trails, realistic faces, or controls that hide the court.

`design/key-screen.html` is the first sketch, with an invented point. The page is in `web/`: `?point=men-1` chooses the point, `?eyes=2` enters a player, `?t=` goes to a second and `?l=en` switches language.
