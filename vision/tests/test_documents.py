import copy
import json
import math
from itertools import pairwise

import pytest

from ppv import court, evaluate, flights, hits, margins, rally, report, signals

NUMBERS = json.loads((report.DOCS / "evaluation.json").read_text(encoding="utf-8"))
POINTS = {
    name: json.loads((rally.VIEWER / f"{name}.json").read_text(encoding="utf-8"))
    for name in rally.SHOWN
}
POINT = POINTS["women-1"]
ALL = pytest.mark.parametrize("point", POINTS.values(), ids=POINTS)


@ALL
def test_every_point_follows_the_contract(point):
    rally.check(point)


@pytest.mark.parametrize(
    "damage",
    [
        lambda d: d["players"].pop(),
        lambda d: d["ball"]["path"].pop(),
        lambda d: d["hits"][0].update(stroke="Volley"),
        lambda d: d["hits"][0].update(time=9999),
        lambda d: d.pop("source"),
        lambda d: d["players"][0]["feet"].__setitem__(0, [1]),
        lambda d: d["players"][0]["joints"].pop(),
        lambda d: d["camera"].update(vertical_fov=0),
        lambda d: d["ending"].update(how="nobody knows"),
        lambda d: d["ending"].update(at=None),
        lambda d: d["ending"].update(at=0.1),
        lambda d: d["ball"]["from"].pop(),
        lambda d: d["ball"]["from"][0].update(by="a guess"),
        lambda d: d["bounces"].reverse(),
        lambda d: d["bounces"][-1].pop("after"),
        lambda d: d["bounces"][1].update(after=True),
    ],
)
def test_a_broken_file_is_refused(damage):
    broken = copy.deepcopy(POINT)
    damage(broken)
    with pytest.raises(Exception, match=r"."):
        rally.check(broken)


def ball_between(point, a, b):
    rate = point["fps"] * point["ball"]["every"]
    return [p for p in point["ball"]["path"][round(a * rate) : round(b * rate) + 1] if p]


@ALL
def test_every_point_begins_with_a_serve_and_says_how_it_ends(point):
    assert point["hits"][0]["stroke"] == "Serve"
    assert point["ending"]["how"] in ("net", "in", "out")
    last = "far" if point["hits"][-1]["player"] < 2 else "near"
    assert (point["ending"]["won"] == last) == (point["ending"]["how"] == "in")


@ALL
def test_the_file_begins_before_the_serve_and_goes_on_after_the_point(point):
    end = (point["frames"] - 1) / point["fps"]
    assert 0.3 < point["hits"][0]["time"] <= margins.LEAD + 0.1
    assert margins.TAIL <= end - point["ending"]["at"] < margins.TAIL + 0.1
    assert [span["by"] for span in point["ball"]["from"]] == ["marks", "flight", "physics"]
    assert point["ball"]["from"][0]["until"] == pytest.approx(point["hits"][0]["time"], abs=0.002)


@ALL
def test_the_serve_has_one_bounce_before_it_at_most_and_next_to_the_server(point):
    serve = point["hits"][0]
    before = [b for b in point["bounces"] if b["time"] < serve["time"]]
    assert len(before) <= 1
    for bounce in before:
        assert bounce["surface"] == "floor"
        assert math.dist(bounce["at"][::2], serve["at"][::2]) < 1.5


@ALL
def test_the_ending_is_the_moment_when_the_rules_say_it(point):
    last, over = point["hits"][-1]["time"], point["ending"]["at"]
    mine = [b for b in point["bounces"] if last < b["time"] <= over]
    floors = [b for b in mine if b["surface"] == "floor"]
    if point["ending"]["how"] == "net":
        assert not mine
    else:
        assert mine[0]["surface"] == "floor" and len(floors) in (1, 2)
        assert len(floors) == 1 or floors[1]["time"] == over


@ALL
def test_after_the_point_the_ball_goes_on_without_jumps_and_gets_slower(point):
    rate = point["fps"] * point["ball"]["every"]
    start = math.ceil(point["hits"][-1]["time"] * rate)
    path = point["ball"]["path"][start:]
    assert all(path)
    speeds = [[(q - p) * rate for p, q in zip(a, b, strict=True)] for a, b in pairwise(path)]
    sizes = [math.hypot(*s) for s in speeds]
    assert max(sizes) < 45
    assert sum(sizes[-25:]) / 25 < sum(sizes[:25]) / 25
    # Only a floor, a wall or the net turns it: where a flight is joined to the next it goes on.
    touches = [b["time"] for b in point["bounces"]]
    if point["ending"]["how"] == "net":
        touches.append(point["ending"]["at"])
    for k, (a, b) in enumerate(pairwise(speeds)):
        when = (start + k + 1) / rate
        _, height, along = path[k + 1]
        rolls = height < 0.1
        by_the_net = abs(along) < 0.05 and height < court.NET_POST  # it can touch it twice
        if not rolls and not by_the_net and min(abs(when - t) for t in touches) > 1.5 / rate:
            assert math.dist(a, b) < 3.5


@ALL
def test_nobody_jumps_from_one_place_to_another_after_the_point(point):
    last = round(point["hits"][-1]["time"] * point["fps"])
    for player in point["players"]:
        feet = player["feet"][last + 1 :]
        steps = [math.dist(a, b) for a, b in pairwise(feet) if a and b]
        assert not steps or max(steps) * point["fps"] < rally.SPRINT + 1


@ALL
def test_the_ball_goes_over_the_net_in_every_shot_and_in_the_last_one_too(point):
    """The last flight is included: one of them once crossed the net 6 cm above the floor."""
    moments = [h["time"] for h in point["hits"]] + [point["ending"]["at"]]
    for number, (a, b) in enumerate(pairwise(moments)):
        path = ball_between(point, a, b)
        crossing = [q for p, q in pairwise(path) if (p[2] < 0) != (q[2] < 0)]
        if number == len(moments) - 2 and point["ending"]["how"] == "net":
            assert not crossing
            assert abs(path[-1][2]) < 0.15 and path[-1][1] < court.NET_POST
        else:
            assert crossing and crossing[0][1] > court.NET_CENTRE - 0.05


@ALL
def test_no_bounce_gives_speed_and_none_happens_away_from_its_surface(point):
    rate = point["fps"] * point["ball"]["every"]
    path = point["ball"]["path"]
    walls = {"left": (0, -5), "right": (0, 5), "far": (2, -10), "near": (2, 10), "floor": (1, 0)}
    for bounce in point["bounces"]:
        axis, value = walls[bounce["surface"]]
        assert abs(bounce["at"][axis] - value) < 0.08
        k = math.floor(bounce["time"] * rate)
        around = path[k - 1 : k + 3]
        if len(around) == 4 and all(around):
            before, after = (math.dist(*around[i : i + 2]) for i in (0, 2))
            assert after < 1.05 * before


@ALL
def test_the_ball_stays_over_the_floor_and_so_do_the_bodies(point):
    assert min(p[1] for p in point["ball"]["path"] if p) > -0.01
    joints = [j for player in point["players"] for body in player["joints"] if body for j in body]
    assert min(j[1] for j in joints) >= 0.05


@ALL
def test_the_ball_is_where_the_hits_say_and_the_hand_is_near(point):
    far = []
    for hit in point["hits"]:
        near = ball_between(point, hit["time"], hit["time"])
        assert near and math.dist(near[0], hit["at"]) < 0.4
        player = point["players"][hit["player"]]
        frame = min(point["frames"] - 1, round(hit["time"] * point["fps"]))
        if player["joints"][frame]:
            wrists = player["joints"][frame][4:6]
            far.append(min(math.dist(w, hit["at"]) for w in wrists))
    assert max(far) < 1.0
    assert sorted(far)[len(far) // 2] < 0.6


def test_the_report_says_what_was_measured():
    written = (report.DOCS / "EVALUATION.md").read_text(encoding="utf-8")
    assert written == report.markdown(NUMBERS)
    example = json.loads(report.EXAMPLE.read_text(encoding="utf-8"))
    assert (report.DOCS / "img" / "point.svg").read_text(encoding="utf-8") == report.picture(
        example
    )


def test_the_words_of_the_report_follow_the_constants_of_the_code():
    """A threshold that is written by hand ends up being false, as it already did once."""
    words = report.markdown(NUMBERS)
    assert f"up to {hits.SLACK} frames outside" in words
    assert NUMBERS["men"]["tolerance"]["outside"][hits.SLACK] == NUMBERS["men"]["hits"]["f1"]
    assert max(evaluate.GONE) > signals.BALL_GAP
    assert f"{2 * flights.AROUND + 1} frames" in words


def test_the_readme_quotes_the_measured_numbers():
    readme = (report.DOCS.parent / "README.md").read_text(encoding="utf-8")
    men, ball = NUMBERS["men"], NUMBERS["ball"]
    for number in (
        f"{men['hits']['f1']:.3f}",
        f"{men['strokes']['accuracy_four'] * 100:.0f}%",
        f"{men['simple_rule_and_rules']['f1']:.3f}",
        f"{men['found_and_named']:.3f}",
        f"{ball['real']['landing_m']['whole']['median'] * 100:.0f} cm",
        f"{ball['simulated']['error_m']['chain']['median'] * 100:.0f} cm",
        f"{ball['simulated']['error_at_hits_m']['chain']['median'] * 100:.0f} cm",
        f"{ball['simulated']['error_m']['chain_blind']['median'] * 100:.0f} cm",
    ):
        assert number in readme, number
