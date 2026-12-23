"""Commands. `ppv evaluate` measures; `ppv point` writes a point for the viewer."""

import argparse
import json
import os

# Each worker process does small sums: more threads inside it only cost memory.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")


def main() -> None:
    parser = argparse.ArgumentParser(prog="ppv", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("fetch", help="download the published labels (70 MB) and check them")
    evaluate = commands.add_parser("evaluate", help="measure everything")
    evaluate.add_argument("--open-test", action="store_true", help="also use the men's final")
    point = commands.add_parser("point", help="write one point of the men's final")
    point.add_argument("--list", action="store_true", help="show the points and stop")
    point.add_argument("--number", type=int, default=0, help="which point, in order")
    point.add_argument("--out", default="match.json")
    commands.add_parser("report", help="write the documents again from the saved numbers")
    options = parser.parse_args()

    from . import labels

    if options.command == "fetch":
        print(labels.fetch())
    elif options.command == "evaluate":
        from . import evaluate as measuring

        report = measuring.run(options.open_test)
        if options.open_test:
            measuring.save(report)
            from . import report as writing

            writing.write_all()
        print(json.dumps(report, indent=2))
    elif options.command == "report":
        from . import report as writing

        writing.write_all()
    elif options.command == "point":
        from pathlib import Path

        from . import rally

        match = labels.load("men")
        found = rally.points(match, rally.recall(match.name))
        if options.list:
            for number, hits in enumerate(found):
                print(f"{number:3} {len(hits):3} hits  {' '.join(h[1] for h in hits)}")
            return
        document, quality = rally.write(match, "Men's final, Barcelona 2022", found[options.number])
        text = json.dumps(document, separators=(",", ":"))
        Path(options.out).write_text(text + "\n", encoding="utf-8", newline="\n")
        print(json.dumps(quality | {"kilobytes": round(len(text) / 1024)}))


if __name__ == "__main__":
    main()
