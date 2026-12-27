"""Writes docs/EVALUATION.md and the picture of a real point. Nobody types a number by hand."""

import json
from itertools import pairwise
from pathlib import Path

from . import clock
from .evaluate import GONE
from .flights import AROUND, CAMERA_SHAKE, Detector
from .hits import SLACK
from .labels import STROKES
from .signals import BALL_GAP

DOCS = Path(__file__).resolve().parents[3] / "docs"
EXAMPLE = DOCS.parent / "web" / "public" / "points" / "women-1.json"
TURF, LINE, BALL = "#2456BF", "#F5F7F2", "#D6F24B"
GLASS, STEEL = "#A9D3D8", "#1B2A3A"
FONT = "Saira, Segoe UI, Helvetica, Arial, sans-serif"


def markdown(r: dict) -> str:
    men, women, ball = r["men"], r["women"], r["ball"]
    h, low, high = men["hits"], *men["hits"]["interval"]
    real, camera = ball["real"], ball["camera"]
    fake, touch = ball["simulated"]["error_m"], ball["simulated"]["error_at_hits_m"]
    land = real["landing_m"]
    strokes = men["strokes"]
    frame = 1000 / clock.FPS
    cm = lambda row: f"{row['median'] * 100:.0f} cm | {row['p90'] * 100:.0f} cm"
    between = lambda row: "{:.0f} to {:.0f}".format(*(100 * v for v in row["interval"]))
    span = lambda row: f"{row['median'] * 100:.0f} cm | {between(row)} | {row['p90'] * 100:.0f} cm"
    m = lambda row: f"{row['median']:.2f} m | {row['p90']:.1f} m"
    px = lambda row: f"{row['median']:.1f} | {row['p90']:.1f}"
    line = lambda row: f"{row['f1']:.3f} | {row['precision']:.3f} | {row['recall']:.3f}"
    rows = "\n".join(
        f"| {name} | {strokes['auc'][name]:.3f} | {women['strokes']['auc'][name]:.3f} |"
        for name in STROKES
    )
    table = "\n".join(
        f"| **{name}** | " + " | ".join(str(v) for v in marks) + " |"
        for name, marks in zip(STROKES, strokes["table"], strict=True)
    )
    strict = "\n".join(
        f"| {k} ({k * frame:.0f} ms) | {outside:.3f} | {middle:.3f} |"
        for k, (outside, middle) in enumerate(
            zip(men["tolerance"]["outside"], men["tolerance"]["middle"], strict=True)
        )
    )
    worse = men["worse_inputs"]
    gone = "\n".join(
        f"| The ball disappears around every hit, for {k} frames ({k / clock.FPS:.2f} s) "
        f"| {worse[f'ball_gone_at_hits_{k}']:.3f} |"
        for k in GONE
    )
    other = strokes["table"][-1]
    said_other = sum(row[-1] for row in strokes["table"])
    kinds = ball["simulated"]["kinds"]
    how = Detector()
    return f"""# How good is it?

Written by `ppv evaluate --open-test`. The rules were [committed before](EVALUATION-PROTOCOL.md) opening the test. Everything was learned from the **women's final**; the numbers below are from the **men's final**, with other players.

**The input is not the video.** It is the published labels of [PadelTracker100](https://doi.org/10.5281/zenodo.17020011): bodies, ball and positions found by models (YOLOv8 and ViTPose-L) and then reviewed by people. With an automatic detector alone the numbers would be lower. That step is not measured here.

## In one paragraph

It finds **{h["recall"]:.1%} of the hits** and {h["precision"]:.1%} of what it calls a hit is one: **F1 {h["f1"]:.3f}** (95% interval {low:.3f} to {high:.3f}, {h["marked"]} hits in {men["minutes"]} minutes of play). Finding the hit **and** naming the stroke right: F1 **{men["found_and_named"]:.3f}**. The ball, with one camera: when its marks around a bounce of the real match are covered, it is placed **{land["whole"]["median"] * 100:.0f} cm** (median) from where it touched the floor. In simulated points, where the truth is known all the time, **{fake["chain"]["median"] * 100:.0f} cm** along the path and {touch["chain"]["median"] * 100:.0f} at the moment of the hit.

## Finding the hits

| | F1 | Precision | Recall |
|---|---|---|---|
| **Model and rules of padel** | **{h["f1"]:.3f}** | {h["precision"]:.3f} | {h["recall"]:.3f} |
| Model alone | {line(men["without_rules"])} |
| Simple rule and rules of padel | {line(men["simple_rule_and_rules"])} |
| Simple rule: ball near a hand and a sharp turn | {line(men["simple_rule"])} |
| Chance: same findings, marks moved one second | {men["marks_moved_1s"]:.3f} | | |

The simple rule also gets the rules of padel, so the fair comparison is {h["f1"]:.3f} against {men["simple_rule_and_rules"]["f1"]:.3f}. The interval draws points of this match: it says nothing about other matches.

**How strict is this?** People marked each hit as a stretch of video, typically {men["mark_frames"]:.0f} frames long ({men["mark_frames"] / clock.FPS:.2f} s). A finding counts if it falls inside, or up to {SLACK} frames outside. This is the F1 for other tolerances:

| Frames of tolerance | Outside the stretch | From its middle |
|---|---|---|
{strict}

The last column is hard to read: nobody marked the exact moment of contact, and the middle of the stretch is not it.

**Other checks**

| Changed | F1 |
|---|---|
| The other way round: learn from the men, look at the women | {r["swapped"]["f1"]:.3f} |
| The ball disappears in 30% of the frames, one by one | {worse["ball_missing_30"]:.3f} |
{gone}
| Bodies and ball tremble | {worse["noisy"]:.3f} |

A hole of up to {BALL_GAP - 1} frames is crossed with a straight line before looking for hits, so five frames hide the contact but not the turn. The rules were set on the women's final, so the first row is not a clean test of them.

The rules remove {men["without_rules"]["found"] - h["found"]} findings of the model. {men["without_rules"]["lost_by_the_rules"]} of them were real hits: that is their price.

Nobody marked *who* hit, so that part has no direct score. There is an indirect one: after a hit the ball must cross the net. The model alone respects it in {men["opposite_sides"]["without_rules"]:.1%} of consecutive hits without being told.

## Naming the stroke

Among the four strokes with a name it is right **{strokes["accuracy_four"]:.1%}** of the time ({strokes["balanced_four"]:.1%} if each stroke weighs the same); always saying the commonest would give {strokes["always_the_commonest"]:.1%}. With "Other", which is what people could not name either, it is right {strokes["accuracy_all"]:.1%}.

| Marked as | {" | ".join(STROKES)} |
|---|---|---|---|---|---|
{table}

It hardly ever says "Other": {said_other} times, against {sum(other)} marked. Most of the remaining mistakes are forehands and backhands near the body, where both hands are together.

| Stroke | ROC-AUC, men's final | ROC-AUC, women's final |
|---|---|---|
{rows}

## The ball in space

![A real point seen from above and from the side, with the ball rising over the net and bouncing on the glass](img/point.svg)

### In the real match, in metres

Nobody knows where the ball was, with one exception: when it touches the floor its height is known, and then its mark in the image gives its place. So the marks around each bounce are covered, {2 * AROUND + 1} frames ({(2 * AROUND + 1) / clock.FPS:.2f} s), the point is solved without them, and the ball is looked for where it really landed. **{land["bounces"]} bounces**, all the ones with a clear turn in the image and enough marks around.

| Distance to where it landed | Median | 95% interval, cm | One in ten above |
|---|---|---|---|
| **Whole point** | {span(land["whole"])} |
| The marks on each side, followed in a straight line | {span(land["lines"])} |

It is the solver, looking at all the marks, who says that those bounces were on the floor. And the place read from the marks is not perfect either: in simulated bounces, read the same way, it is {ball["simulated"]["bounce_read_from_marks_m"]["median"] * 100:.0f} cm off.

### In simulation, where the truth is known all the time

{ball["simulated"]["points"]} points of five shots: {kinds["serve"]} serves, {kinds["drive"]} drives, {kinds["lob"]} lobs and {kinds["smash"]} smashes. Each point draws its own ball, air, spin and bounces, and a camera worked out from marks that are {CAMERA_SHAKE:.0f} pixels off. The frames without ball are copied from real points of the women's final, with their real length. Hits are lost ({how.lost:.0%}), invented ({how.false:.0%}), badly named ({how.misnamed:.0%}) and late ({how.late * 1000:.0f} ms) as in that match; {ball["simulated"]["points_with_a_wrong_hit"]} points have a hit too many or too few.

| Error along the path | Median | 95% interval, cm | One in ten above |
|---|---|---|---|
| Each shot alone, without the players | {span(fake["alone_blind"])} |
| Each shot alone | {span(fake["alone"])} |
| Whole point, without the players | {span(fake["chain_blind"])} |
| **Whole point** | {span(fake["chain"])} |

"Without the players" means without knowing where they stand or how high each stroke is hit. The rows with players know it roughly: the ball is somewhere within a metre of their feet.

The same solver, when the input is better or worse:

| Whole point | Along the path | One in ten above | At the hits | One in ten above |
|---|---|---|---|---|
| Every hit found, no frames missing | {cm(fake["easy"])} | {cm(touch["easy"])} |
| Every hit found, real holes | {cm(fake["holes"])} | {cm(touch["holes"])} |
| **As the detector gives it** | {cm(fake["chain"])} | {cm(touch["chain"])} |
| Only the points where a hit is missing or invented | {cm(fake["wrong_hits"])} | | |

The moment of the hit is the hardest: the ball is at the end of two arcs, near a body, and nothing says its height. With every hit found it gets the right sequence of bounces in {ball["simulated"]["same_bounces"]:.0%} of the shots.

### Other checks in the real match

{real["points"]} points, {real["begin_with_a_serve"]} of them from the serve, and {real["shots"]} shots.

*How far is the ball from whoever hits it?* The solver is told on which side the hitter is, and nothing else. People hit the ball half a metre to a metre away from their feet, so this cannot be zero.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | {m(real["distance_to_player_m"]["whole"])} |
| Usual height of each stroke, on the line of sight | {m(real["distance_to_player_m"]["fixed_height"])} |
| Each shot alone | {m(real["distance_to_player_m"]["one_by_one"])} |

*Where was the ball while it was covered?* Four frames in the middle of each shot are hidden, in the {real["covered_px"]["shots"]} shots with enough marks for it. In pixels, so it says nothing about depth. The curve sees six frames; the solver sees the whole point.

| | Median | One in ten above |
|---|---|---|
| **Whole point** | {px(real["covered_px"]["whole"])} |
| Cubic curve through the frames on both sides | {px(real["covered_px"]["cubic"])} |
| Straight line | {px(real["covered_px"]["line"])} |

The solver is closer than the curve in {real["covered_px"]["better_than_cubic"]:.0%} of the shots: in the easy ones both are good, and it wins in the bad ones.

*What each shot alone gets wrong, and the whole point is not allowed to.* This is how the solver is built, not a proof that it is right.

| | Each shot alone | Whole point |
|---|---|---|
| Gap between two shots that meet at a hit, median | {real["one_by_one"]["gap_m"]["median"]:.2f} m | none |
| Shots that would go under the net | {real["one_by_one"]["under_net"]:.0%} | {real["whole"]["under_net"]:.1%} |
| Distance to the ball in the image, median | {real["one_by_one"]["error_px"]["median"]:.1f} px | {real["whole"]["error_px"]["median"]:.1f} px |

The camera was worked out from {camera["marks"]} marks of the court: {camera["height_m"]:.1f} m high, {camera["behind_glass_m"]:.1f} m behind the glass and {camera["from_centre_m"]:.0f} m from the centre. The authors of the data report 7.6 and 15.5. A mark left out of the sum falls {camera["left_out_px"]:.1f} pixels away.

## What earlier versions got wrong

Two outside reviews made this project measure again.

**The first report said 11 cm** in simulation. The solver knew where the players stood and the report did not say so; the sample was small and lucky; and the simulator shared constants with the code it was judging.

**The second said 15 cm**, in points that were too easy: every hit was found, frames went missing one by one, and nobody played a lob. It also named two of its own thresholds wrong, and said that the ball disappeared around every hit when it was half of them. The players stood 24 to 38 cm away from their place, because their ankles were taken as if they touched the floor. One of the points of the page ended with a ball that crossed the net at the height of a shoe.

**The page then said who won a point that was still being played.** The solver had lost the last strokes: 1.1 seconds after what it took for the winning smash, the marks of the ball turn in the air, and people had marked two more strokes. That point was replaced. Now an ending is refused if it does not agree with every human mark after the last hit, of the ball and of the strokes. The measured numbers did not change, because no score is given to who wins.

What changed each time, and what was expected before measuring, is in the [protocol](EVALUATION-PROTOCOL.md). The hits of the men's final were measured once and that number never moved.

## A discovery in the data

The labels are published as 30 frames per second. The footage is really 25: **one frame in six repeats the previous one**, in all the points of both matches. It is invisible by eye and ruins any speed: the ball seems to stop five times per second. `clock.py` finds and removes them.

## Limits

- Two matches, one tournament, one camera, professional players. An amateur match filmed with a phone is another problem.
- Height is estimated with physics, never measured. The spin of real shots is not known.
- The side walls are treated as glass. In a real court most of them is wire mesh, and a ball bounces off it in odd ways.
- The bodies of the viewer are lifted from the same labels, with bones of fixed length. Their depth was not measured against anything.
- Who won each point of the page is worked out from its last flight. The data does not say it.
- The seven points of the page were chosen by hand, to tell different stories, among the ones that begin with a serve, where the ball does nothing impossible and whose ending agrees with what people marked. They look better than a point taken at random.
- What the page shows before the serve and after the point is not measured. After the last flight the ball is calculated; how it rolls on the turf and how the net gives it back are assumed.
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
    out += [
        _path([plan(*p) for p in player["feet"] if p], GLASS, 2, 0.75)
        for player in point["players"]
    ]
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
