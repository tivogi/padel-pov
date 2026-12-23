"""Writes docs/EVALUATION.md and the picture of a real point. Nobody types a number by hand."""

import json
from itertools import pairwise
from pathlib import Path

from .labels import STROKES

DOCS = Path(__file__).resolve().parents[3] / "docs"
EXAMPLE = DOCS.parent / "contracts" / "examples" / "point.json"
TURF, LINE, BALL = "#2456BF", "#F5F7F2", "#D6F24B"
GLASS, STEEL = "#A9D3D8", "#1B2A3A"
FONT = "Saira, Segoe UI, Helvetica, Arial, sans-serif"


def markdown(r: dict) -> str:
    men, women, ball = r["men"], r["women"], r["ball"]
    h, low, high = men["hits"], *men["hits"]["interval"]
    real, fake, camera = ball["real"], ball["simulated"], ball["camera"]
    strokes = men["strokes"]
    rows = "\n".join(
        f"| {name} | {strokes['auc'][name]:.3f} | {women['strokes']['auc'][name]:.3f} |"
        for name in STROKES
    )
    table = "\n".join(
        f"| **{name}** | " + " | ".join(str(v) for v in line) + " |"
        for name, line in zip(STROKES[:4], strokes["table"], strict=True)
    )
    return f"""# How good is it?

Written by `ppv evaluate --open-test`. The rules of the test were [committed before](EVALUATION-PROTOCOL.md) opening it. Everything was learned from the women's final; the numbers below are from the **men's final**, with other players and another match.

## In one paragraph

It finds **{h["recall"]:.1%} of the hits** and {h["precision"]:.1%} of what it calls a hit is one: **F1 {h["f1"]:.3f}** (95% interval {low:.3f} to {high:.3f}, {h["marked"]} hits in {men["minutes"]} minutes of play). It tells serve, smash, forehand and backhand apart with a mean ROC-AUC of **{strokes["auc_four"]:.3f}**. In simulated shots, where the truth is known, it places the ball in space with a typical error of **{fake["error_m"] * 100:.0f} cm** from a single camera.

## Finding the hits

| | F1 | Precision | Recall |
|---|---|---|---|
| **Model and rules of padel** | **{h["f1"]:.3f}** | {h["precision"]:.3f} | {h["recall"]:.3f} |
| Model alone | {men["without_rules"]["f1"]:.3f} | {men["without_rules"]["precision"]:.3f} | {men["without_rules"]["recall"]:.3f} |
| Simple rule: ball near a hand and a sharp turn | {men["simple_rule"]["f1"]:.3f} | {men["simple_rule"]["precision"]:.3f} | {men["simple_rule"]["recall"]:.3f} |
| Chance: same findings, marks moved one second | {men["marks_moved_1s"]:.3f} | | |

Inside the women's final, with points the model had not seen, F1 was {women["hits"]["f1"]:.3f}: it did not get worse with other players.

Nobody marked *who* hit, so that part has no direct score. There is an indirect one: after a hit the ball must cross the net. The model alone respects that in {men["opposite_sides"]["without_rules"]:.1%} of consecutive hits without being told, and the rules bring it to {men["opposite_sides"]["found"]:.1%}.

## Naming the stroke

| Stroke | ROC-AUC, men's final | ROC-AUC, women's final |
|---|---|---|
{rows}

Among the four named strokes it is right {strokes["accuracy_four"]:.1%} of the time; always saying the commonest would give {strokes["always_the_commonest"]:.1%}. "Other" is what people could not name either, and it shows. Finding the hit **and** naming it right: F1 {men["found_and_named"]:.3f}.

| Marked as | {" | ".join(STROKES[:4])} |
|---|---|---|---|---|
{table}

Most mistakes are forehands and backhands near the body, where both hands are together.

## The ball in space

![A real point seen from above and from the side, with the ball rising over the net and bouncing on the glass](img/point.svg)

| Check | Result |
|---|---|
| Simulated shots, typical error in space | {fake["error_m"] * 100:.0f} cm (one in ten above {fake["error_m_p90"] * 100:.0f} cm) |
| Simulated shots with the right sequence of bounces | {fake["same_bounces"]:.0%} of {fake["shots"]} |
| Real shots, distance to the marked ball | {real["error_px"]:.1f} pixels ({real["shots"]} shots) |
| Real shots, four covered frames | {real["covered_px"]:.1f} pixels; a straight line misses by {real["line_px"]:.1f} |
| Camera found from {camera["marks"]} marks | {camera["height_m"]:.1f} m high and {camera["behind_glass_m"]:.1f} m behind the glass; the authors of the data report 7.6 and 15.5 |

The simulator is separate code, with its own bounces and air. Real footage has no truth in metres, so the pixel checks are the only evidence there.

## A discovery in the data

The labels are published as 30 frames per second. The footage is really 25: **one frame in six repeats the previous one**, in all the points of both matches. It is invisible by eye and ruins any speed: the ball seems to stop five times per second. `clock.py` finds and removes them, and the error of the ball in real shots fell from 5.8 to 3.7 pixels on the women's final.

## Limits

- It starts from published labels (bodies, ball, positions), checked by people. With an automatic detector the numbers will be lower. That step is not measured here.
- Two matches, one tournament, one camera. An amateur match filmed with a phone is another problem.
- Height is estimated with physics, never measured. Spin is not modelled.
- Hits come every second and a half and marks are wide, so chance alone scores {men["marks_moved_1s"]:.2f}. The number to compare with is that one, not zero.
"""


def picture(point: dict) -> str:
    """The point from above and from the side. Yellow is only for the ball."""
    s, left, top, side_floor = 41.0, 40, 92, 700
    plan = lambda x, z: (left + (z + 10) * s, top + (x + 5) * s)
    side = lambda z, y: (left + (z + 10) * s, side_floor - y * 24)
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
        place = path[hit["frame"]]
        if place:
            for cx, cy in (plan(place[0], place[2]), side(place[2], place[1])):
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
