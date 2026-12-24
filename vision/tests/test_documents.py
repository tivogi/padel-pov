import copy
import itertools
import json
import math

import pytest

from ppv import rally, report

POINT = json.loads(report.EXAMPLE.read_text(encoding="utf-8"))
NUMBERS = json.loads((report.DOCS / "evaluation.json").read_text(encoding="utf-8"))


def test_the_example_follows_the_contract():
    rally.check(POINT)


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
    ],
)
def test_a_broken_file_is_refused(damage):
    broken = copy.deepcopy(POINT)
    damage(broken)
    with pytest.raises(Exception, match=r"."):
        rally.check(broken)


def ball_between(a, b):
    rate = POINT["fps"] * POINT["ball"]["every"]
    return POINT["ball"]["path"][round(a * rate) : round(b * rate) + 1]


def test_the_ball_crosses_the_net_between_hits():
    for a, b in itertools.pairwise(POINT["hits"]):
        assert a["at"][2] * b["at"][2] < 0
        crossing = [p for p in ball_between(a["time"], b["time"]) if p and abs(p[2]) < 0.3]
        assert crossing and all(p[1] > 0.85 for p in crossing)


def test_the_ball_is_where_the_hits_say():
    for hit in POINT["hits"]:
        near = [p for p in ball_between(hit["time"], hit["time"]) if p]
        assert near and math.dist(near[0], hit["at"]) < 0.4


def test_the_ball_never_goes_through_the_floor():
    assert min(p[1] for p in POINT["ball"]["path"] if p) > -0.05


def test_the_report_says_what_was_measured():
    written = (report.DOCS / "EVALUATION.md").read_text(encoding="utf-8")
    assert written == report.markdown(NUMBERS)
    assert (report.DOCS / "img" / "point.svg").read_text(encoding="utf-8") == report.picture(POINT)


def test_the_readme_quotes_the_measured_numbers():
    readme = (report.DOCS.parent / "README.md").read_text(encoding="utf-8")
    men, ball = NUMBERS["men"], NUMBERS["ball"]
    for number in (
        f"{men['hits']['f1']:.3f}",
        f"{men['strokes']['auc_four']:.3f}",
        f"{men['simple_rule_and_rules']['f1']:.3f}",
        f"{men['found_and_named']:.3f}",
        f"{ball['simulated']['error_m']['chain']['median'] * 100:.0f} cm",
        f"{ball['simulated']['error_m']['chain_blind']['median'] * 100:.0f} cm",
    ):
        assert number in readme, number
