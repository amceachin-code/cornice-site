"""Fetch wide.tif: USGS 3DEP elevation around Mammoth, out to the Ritter
Range, for render.py's lidar lines.

One request to the National Map's 3DEP image service: a 24 x 18 km box in
UTM zone 11N (EPSG:32611), 1200 x 900 cells (20 m), 32-bit float meters.
The box is wide enough to hold Mount Ritter, Banner Peak and the Minarets
to the west and the town to the east. The file is about 5 MB and is not
committed (see .gitignore); run this once before render.py.
"""
import os
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))

# The box, in UTM 11N meters: west, east, south, north.
E0, E1, N0, N1 = 303000, 327000, 4160000, 4178000

URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?"


def request_url():
    """The exportImage request for the box, as one URL."""
    params = {
        "bbox": f"{E0},{N0},{E1},{N1}",
        "bboxSR": 32611,
        "imageSR": 32611,
        "size": "1200,900",
        "format": "tiff",
        "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
    }
    return URL + urllib.parse.urlencode(params)


if __name__ == "__main__":
    req = urllib.request.Request(request_url(), headers={"User-Agent": "cornice-hero-art/1.0"})
    with urllib.request.urlopen(req, timeout=120) as res:
        data = res.read()
    out = os.path.join(HERE, "wide.tif")
    open(out, "wb").write(data)
    print(f"wrote {out} ({len(data) / 1e6:.1f} MB)")
