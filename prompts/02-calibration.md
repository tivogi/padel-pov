# 02. From pixels to metres

**Read first:** `CLAUDE.md`, `docs/ARCHITECTURE.md` ("Geometry"), ADR 0002.

**Build** in `vision/`, with Python 3.12, uv and OpenCV:

1. The court as data: known points in metres, taken from the official rules, with the source in a comment.
2. A synthetic camera that photographs those points. It is the base of all the tests.
3. The mapping from image to ground, tolerant to badly marked points, with an estimate of its error in centimetres.
4. A small tool to mark the points on one frame, that shows the court drawn on top of the image.
5. A check that the camera did not move during the point.

**Write the tests first:** exact recovery without noise, bounded error with noise of two pixels, one point completely wrong, a point outside the image, and a camera that moves halfway.

**Do not:** search for the lines automatically yet, or accept a calibration without its error.

**Done when:** tests pass and, if there is a video in `data/`, the court drawn on the frame matches the real lines. Show me that image. If there is no video, stop there and tell me what is missing.
