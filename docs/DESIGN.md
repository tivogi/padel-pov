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
| Ball | `#D6F24B` | The ball and the active control, nothing else |
| Glass | `#A9D3D8` | Walls |
| Frame | `#1B2A3A` | Metal, labels, text on light |
| Dusk | `#F0A07F` | Sky and surroundings |

**Type.** Saira: wide for the title on the board, normal for text.

## Layout

The first thing on screen is **what the camera saw**: the real place of the camera, and four flat paper figures with a dot at each joint, one pair light and the other dark. That explains the computer vision without a paragraph. When the camera loses a player, only the outline stays. The title is on a board in front of the court, where a real one has its advertising, and never touches a foot.

Everything else lives in one dark desk under the court: what is happening, who is looking, and the line of time. That line is the drawing of the rally itself, a zigzag that crosses the net with the name of each stroke. Nothing covers the court except the four labels and a small box with the point, the explanation and the language. On a phone that box becomes a bar above the court. The desk takes the room its words need and the court gets the rest, so no control ever leaves the screen, also with letters twice as large.

Each point is called by what happens in it, read from its own file: "7 shots, a smash ends it". The four labels are placed together, clear of each other, of the ball and of the title. While the point plays they only show the name; stopped, also the distance to the net.

## Motion

| What moves | Why | How |
|---|---|---|
| Camera flight | It is the whole idea: dots gain depth and become people | 1.8 s, slow at both ends, with time stopped |
| Head | Follows the ball as a person would | Ignores small moves, at most 120° per second. At one's own hits it steps back up to 65 cm, so the ball stays in the picture |
| Ring on the floor or the glass | Shows where the ball touched | Grows and fades where it happened |
| Your own hit | You feel it is yours | Time holds for 70 milliseconds |

It needs no animation library: the flight is a function of time next to the render loop.

**Less movement:** the point starts still, a short blink replaces the flight, and the eyes keep one direction.

**Sound** is off until someone asks for it. Hits and bounces are made on the spot and come from where they happen.

On 2026-12-23 it ran at 60 frames per second on a Radeon RX 580, at 1440 by 900. The crowd, the bodies and the labels were redrawn a day later and that has not been measured again. A slower card gets fewer pixels, not fewer frames.

## States

Loading, stand, flight, eyes, slow motion, end of the point, player lost for a moment (the desk says so), point that did not load (with a button to try again), no 3D (a picture and the reason), no JavaScript.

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
