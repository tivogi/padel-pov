"""Writes docs/EVALUATION.md and the picture of a real point. Nobody types a number by hand."""

import json
from itertools import pairwise
from pathlib import Path

from .labels import STROKES

DOCS = Path(__file__).resolve().parents[3] / "docs"
EXAMPLE = DOCS.parent / "web" / "public" / "points" / "women-1.json"
TURF, LINE, BALL = "#2456BF", "#F5F7F2", "#D6F24B"
GLASS, STEEL = "#A9D3D8", "#1B2A3A"
FONT = "Saira, Segoe UI, Helvetica, Arial, sans-serif"


def markdown(r: dict) -> str:
    men, women, ball = r["men"], r["women"], r["ball"]
    h, low, high = men["hits"], *men["hits"]["interval"]
    real, fake, camera = ball["real"], ball["simulated"]["error_m"], ball["camera"]
    strokes = men["strokes"]
    cm = lambda row: f"{row['median'] * 100:.0f} cm | {row['p90'] * 100:.0f} cm"
    m = lambda row: f"{row['median']:.2f} m | {row['p90']:.1f} m"
    px = lambda row: f"{row['median']:.1f} | {row['p90']:.1f}"
    line = lambda row: f"{row['f1']:.3f} | {row['precision']:.3f} | {row['recall']:.3f}"
    rows = "\n".join(
        f"| {name} | {strokes['auc'][name]:.3f} | {women['strokes']['auc'][name]:.3f} |"
        for name in STROKES
    )
    table = "\n".join(
        f"| **{name}** | " + " | ".join(str(v) for v in marks) + " |"
        for name, marks in zip(STROKES[:4], strokes["table"], strict=True)
    )
    worse = men["worse_inputs"]
    return f"""# How good is it?

Written by `ppv evaluate --open-test`. The rules were [committed before](EVALUATION-PROTOCOL.md) opening the test. Everything was learned from the **women's final**; the numbers below are from the **men's final**, with other players.

**The input is not the video.** It is the published labels of [PadelTracker100](https://doi.org/10.5281/zenodo.17020011): bodies, ball and positions found by models (YOLOv8 and ViTPose-L) and then reviewed by people. With an automatic detector alone the numbers would be lower. That step is not measured here.

## In one paragraph

It finds **{h["recall"]:.1%} of the hits** and {h["precision"]:.1%} of what it calls a hit is one: **F1 {h["f1"]:.3f}** (95% interval {low:.3f} to {high:.3f}, {h["marked"]} hits in {men["minutes"]} minutes of play). Finding the hit **and** naming the stroke right: F1 **{men["found_and_named"]:.3f}**. In simulated points, where the truth is known, it places the ball within **{fake["chain"]["median"] * 100:.0f} cm** (median) with one camera, and within {fake["chain_blind"]["median"] * 100:.0f} cm without being told where the players stand.

## Finding the hits

| | F1 | Precision | Recall |
|---|---|---|---|
| **Model and rules of padel** | **{h["f1"]:.3f}** | {h["precision"]:.3f} | {h["recall"]:.3f} |
| Model alone | {line(men["without_rules"])} |
| Simple rule and rules of padel | {line(men["simple_rule_and_rules"])} |
| Simple rule: ball near a hand and a sharp turn | {line(men["simple_rule"])} |
| Chance: same findings, marks moved one second | {men["marks_moved_1s"]:.3f} | | |

The simple rule also gets the rules of padel, so the fair comparison is {h["f1"]:.3f} against {men["simple_rule_and_rules"]["f1"]:.3f}.

**How strict is this?** People marked each hit as a stretch of video, typically {men["mark_frames"]:.0f} frames long (0.36 s). A finding counts if it falls inside, or two frames outside.

| Stricter | F1 |
|---|---|
| Inside the stretch, no frames of grace | {men["no_tolerance"]:.3f} |
| Within two frames (80 ms) of the middle of the stretch | {men["near_the_middle"]:.3f} |

The last row is hard to read: nobody marked the exact moment of contact, and the middle of the stretch is not it.

**Other checks**

| Changed | F1 |
|---|---|
| The other way round: learn from the men, look at the women | {r["swapped"]["f1"]:.3f} |
| The ball disappears in 30% of the frames | {worse["ball_missing_30"]:.3f} |
| The ball disappears around every hit | {worse["ball_hidden_at_hits"]:.3f} |
| Bodies and ball tremble | {worse["noisy"]:.3f} |

The rules remove {men["without_rules"]["found"] - h["found"]} findings of the model. {men["without_rules"]["lost_by_the_rules"]} of them were real hits: that is their price.

Nobody marked *who* hit, so that part has no direct score. There is an indirect one: after a hit the ball must cross the net. The model alone respects it in {men["opposite_sides"]["without_rules"]:.1%} of consecutive hits without being told.

## Naming the stroke

| Stroke | ROC-AUC, men's final | ROC-AUC, women's final |
|---|---|---|
{rows}

Among the four named strokes it is right {strokes["accuracy_four"]:.1%} of the time ({strokes["balanced_four"]:.1%} if each stroke weighs the same); always saying the commonest would give {strokes["always_the_commonest"]:.1%}. "Other" is what people could not name either, and it shows.

| Marked as | {" | ".join(STROKES[:4])} |
|---|---|---|---|---|
{table}

Most mistakes are forehands and backhands near the body, where both hands are together.

## The ball in space

![A real point seen from above and from the side, with the ball rising over the net and bouncing on the glass](img/point.svg)

**In simulation, where the truth is known.** {ball["simulated"]["points"]} points of five shots. Each one draws its own ball, air, spin and bounces, and gives the solver a camera as badly placed as a real one.

| Error in space | Median | One in ten above |
|---|---|---|
| Each shot alone, without the players | {cm(fake["alone_blind"])} |
| Each shot alone | {cm(fake["alone"])} |
| Whole point, without the players | {cm(fake["chain_blind"])} |
| **Whole point** | {cm(fake["chain"])} |

It gets the right sequence of bounces in {ball["simulated"]["same_bounces"]:.0%} of {ball["simulated"]["shots"]} shots.

**In real points nobody knows the truth in metres**, so these are three partial answers, from {real["points"]} points and {real["shots"]} shots.

*How far is the ball from whoever hits it?* The solver is not told where the players are. People hit the ball half a metre to a metre away from their feet, so this cannot be zero.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | {m(real["distance_to_player_m"]["whole"])} |
| Usual height of each stroke, on the line of sight | {m(real["distance_to_player_m"]["fixed_height"])} |
| Each shot alone | {m(real["distance_to_player_m"]["one_by_one"])} |

*Where was the ball while it was covered?* Four frames in the middle of each shot are hidden. In pixels, so it says nothing about depth.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | {px(real["covered_px"]["whole"])} |
| Cubic curve through the frames on both sides | {px(real["covered_px"]["cubic"])} |
| Straight line | {px(real["covered_px"]["line"])} |

*Does it break the laws of physics or of padel?*

| | Each shot alone | Whole point |
|---|---|---|
| Gap between two shots that meet at a hit, median | {real["one_by_one"]["gap_m"]["median"]:.2f} m | none |
| Shots that would go under the net | {real["one_by_one"]["under_net"]:.0%} | {real["whole"]["under_net"]:.0%} |
| Distance to the ball in the image, median | {real["one_by_one"]["error_px"]["median"]:.1f} px | {real["whole"]["error_px"]["median"]:.1f} px |

The camera was worked out from {camera["marks"]} marks of the court: {camera["height_m"]:.1f} m high, {camera["behind_glass_m"]:.1f} m behind the glass and {camera["from_centre_m"]:.0f} m from the centre. The authors of the data report 7.6 and 15.5. A mark left out of the sum falls {camera["left_out_px"]:.1f} pixels away.

## What the first version got wrong

An outside review made this project measure again. The first report said **11 cm** in simulation. The solver knew where the players stood and the report did not say so; the sample was small and lucky; and the simulator shared constants with the code it was judging. Measured properly, that solver gives {fake["alone"]["median"] * 100:.0f} cm with the players and {fake["alone_blind"]["median"] * 100:.0f} without them. The one that solves whole points was written after that, with the women's final and simulated points only. The men's final had already been opened once for the hits.

## A discovery in the data

The labels are published as 30 frames per second. The footage is really 25: **one frame in six repeats the previous one**, in all the points of both matches. It is invisible by eye and ruins any speed: the ball seems to stop five times per second. `clock.py` finds and removes them.

## Limits

- Two matches, one tournament, one camera, professional players. An amateur match filmed with a phone is another problem.
- Height is estimated with physics, never measured. The spin of real shots is not known.
- The bodies of the viewer are lifted from the same labels, with bones of fixed length. Their depth was not measured against anything.
- Hits come every second and a half and marks are wide, so chance alone scores {men["marks_moved_1s"]:.2f}. The number to compare with is that one, not zero.
"""


def picture(point: dict) -> str:
    """The point from above and from the side. Yellow is only for the ball."""
    s, left, top, side_floor = 41.0, 40, 92, 700
    plan = lambda x, z: (left + (z + 10) * s, top + (x + 5) * s)
    side = lambda z, y: (left + (z + 10) * s, side_floor - y * s)
    out = [
        (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 740" role="img" '
        f'aria-label="A real point rebuilt in space" font-family="{FONT}">'),
        f'<rect width="900" height="740" fill="{STEEL}"/>',
        _text(left, 38, "One real point, rebuilt from a single camera", 20, LINE, 600),
        _text(left, 62, f"{point['source']['name']}. {len(point['hits'])} hits. "
              "The height comes from physics.", 14, GLASS),
    ]  # fmt: skip
    (x0, y0), (x1, y1) = plan(-5, -10), plan(5, 10)
    out.append(f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" fill="{TURF}"/>')
    for a, b in (
        ((-5, -6.95), (5, -6.95)),
        ((-5, 6.95), (5, 6.95)),
        ((0, -6.95), (0, 6.95)),
    ):
        out.append(_line(plan(*a), plan(*b), LINE, 1.5, 0.7))
    out.append(_line(plan(-5, 0), plan(5, 0), LINE, 4))
    for player in point["players"]:
        out.append(_path([plan(*p) for p in player["feet"] if p], GLASS, 2, 0.75))
    path = point["ball"]["path"]
    out.append(_path([plan(p[0], p[2]) for p in path if p], BALL, 1.75, 0.95))

    out.append(_line(side(-10, 0), side(10, 0), LINE, 1.5))
    for z in (-10, 10):
        out.append(_line(side(z, 0), side(z, 3), GLASS, 3))
        out.append(_line(side(z, 3), side(z, 4), GLASS, 1, 0.5))
    out.append(_line(side(0, 0), side(0, 0.9), LINE, 4))
    out.append(_path([side(p[2], p[1]) for p in path if p], BALL, 1.75, 0.95))
    for bounce in point["bounces"]:
        x, y, z = bounce["at"]
        for cx, cy in (plan(x, z), side(z, y)):
            out.append(
                f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="5" fill="none" stroke="{LINE}" '
                'stroke-width="1.5"/>'
            )
    for hit in point["hits"]:
        x, y, z = hit["at"]
        for cx, cy in (plan(x, z), side(z, y)):
            out.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="4.5" fill="{BALL}"/>')
    out.append(_text(left, side_floor + 26, "From above and from the side. Dots are hits, "
                     "rings are bounces on the floor or the glass.", 14, GLASS))  # fmt: skip
    return "".join(out) + "</svg>\n"


def _text(x, y, words, size, colour, weight=400) -> str:
    return (
        f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
        f'fill="{colour}">{words}</text>'
    )


def _line(a, b, colour, width, opacity=1.0) -> str:
    return (
        f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" '
        f'stroke="{colour}" stroke-width="{width}" opacity="{opacity}"/>'
    )


def _path(points, colour, width, opacity) -> str:
    # Repeated and almost repeated places only make the file heavier.
    kept = points[:1]
    for _, p in pairwise(points):
        if abs(p[0] - kept[-1][0]) + abs(p[1] - kept[-1][1]) > 1.0:
            kept.append(p)
    d = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in kept)
    return (
        f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{width}" '
        f'opacity="{opacity}" stroke-linejoin="round" stroke-linecap="round"/>'
    )


def write_all() -> None:
    report = json.loads((DOCS / "evaluation.json").read_text(encoding="utf-8"))
    point = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    for path, text in {
        DOCS / "EVALUATION.md": markdown(report),
        DOCS / "img" / "point.svg": picture(point),
    }.items():
        path.write_text(text, encoding="utf-8", newline="\n")
