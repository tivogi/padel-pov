"""Commands. `ppv evaluate` measures; `ppv point` writes a point for the viewer."""

import argparse
import json


def main() -> None:
    parser = argparse.ArgumentParser(prog="ppv", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("fetch", help="download the published labels (70 MB) and check them")
    evaluate = commands.add_parser("evaluate", help="measure everything")
    evaluate.add_argument("--open-test", action="store_true", help="also use the men's final")
    options = parser.parse_args()

    from . import labels

    if options.command == "fetch":
        print(labels.fetch())
    elif options.command == "evaluate":
        from . import evaluate as measuring

        report = measuring.run(options.open_test)
        if options.open_test:
            measuring.save(report)
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
