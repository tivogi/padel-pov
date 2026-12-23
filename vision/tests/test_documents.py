import copy
import itertools
import json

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
        lambda d: d["hits"][0].update(frame=99999),
        lambda d: d.pop("source"),
        lambda d: d["players"][0]["feet"].__setitem__(0, [1]),
    ],
)
def test_a_broken_file_is_refused(damage):
    broken = copy.deepcopy(POINT)
    damage(broken)
    with pytest.raises(Exception, match=r"."):
        rally.check(broken)


def test_the_ball_crosses_the_net_between_hits():
    path, hits = POINT["ball"]["path"], POINT["hits"]
    for a, b in itertools.pairwise(hits):
        assert path[a["frame"]][2] * path[b["frame"]][2] < 0
        crossing = [p for p in path[a["frame"] : b["frame"]] if abs(p[2]) < 0.6]
        assert all(p[1] > 0.85 for p in crossing)


def test_the_ball_never_goes_through_the_floor():
    assert min(p[1] for p in POINT["ball"]["path"] if p) > -0.05


def test_the_report_says_what_was_measured():
    written = (report.DOCS / "EVALUATION.md").read_text(encoding="utf-8")
    assert written == report.markdown(NUMBERS)
    assert (report.DOCS / "img" / "point.svg").read_text(encoding="utf-8") == report.picture(POINT)


def test_the_readme_quotes_the_measured_numbers():
    readme = (report.DOCS.parent / "README.md").read_text(encoding="utf-8")
    men = NUMBERS["men"]
    for number in (
        f"{men['hits']['f1']:.3f}",
        f"{men['strokes']['auc_four']:.3f}",
        f"{men['simple_rule']['f1']:.3f}",
        f"{NUMBERS['ball']['simulated']['error_m'] * 100:.0f} cm",
    ):
        assert number in readme
