# Design

**Idea: from the stand to the court.** The court is the interface. Blue turf, glass, wire mesh and dusk light. There is no panel around it.

## What people should feel

First, "I know this place". Then the flight, and a small shock: the ball comes at you.

## Signature

One movement. Touch a player and time stops while the camera leaves the stand, crosses the glass and settles in that player's eyes. Then the point goes on.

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

**Type.** Saira: wide for the title painted on the turf, normal for text.

## Layout

The title is **on the ground**, painted like the advertising of a real court, so it moves with the camera. Each player carries the corner marks of a detector and the distance to the net: that explains the computer vision without a paragraph.

From inside, the interface shrinks to one dark band with three things: whose eyes, the speed of the ball, and the way back.

## Motion

| What moves | Why | How |
|---|---|---|
| Camera flight | It is the whole idea | 1.7 s, slow at both ends, with time stopped |
| Head | Follows the ball as a person would | Limited turn, never looks straight up |
| Slow motion | Lets you look around | On request |

It needs no animation library: the flight is a function of time next to the render loop. The drawing library is `three` 0.188 (MIT).

**Reduced motion:** a direct change instead of the flight.

Measured on a Radeon RX 580 at 1440 by 900: 60 frames per second from the eyes and 58 on average from the stand, including the first slow frame while loading.

## States

Stand, flight, player's eyes, slow motion, end of the point, track lost (the figure fades and says so), estimated ball (dashed trail), no 3D support (a video with the same content), loading.

## References

| Reference | What we took | What we left |
|---|---|---|
| Real padel courts at dusk | Long shadows of the mesh, lamp posts, warm sky against blue turf | Brands |
| Television replays in ball sports | One question per replay | Glossy graphics |
| Corner marks of object detectors | They tell people a machine is looking | Labels with percentages |
| Flat-colour sports posters | Few planes of colour, recognisable from afar | Realistic textures |

## Do not

A glass panel over the scene, a heat map as the main view, neon trails, realistic faces, or controls that hide the court.

Open `design/key-screen.html` to see it move. `?p=0` to `?p=3` enter a player, `?t=` chooses the second, `?still` freezes it, `?l=en` switches language.
