"""Generate independent geometry samples with the inspection-only ezdxf dependency.
Run python3 scripts/dxf-oracle.py. Not a runtime dependency.
"""
import json
import math
from pathlib import Path
import ezdxf
from ezdxf.math import bulge_to_arc, Vec2
root = Path(__file__).resolve().parents[1]
result = {}
for name in ['curves.dxf', 'panels.dxf']:
    refs = {}
    for e in ezdxf.readfile(root / 'tests/fixtures/artwork' / name).modelspace():
        points = []
        if e.dxftype() == 'SPLINE':
            curve = e.construction_tool()
            points = [[p.x, p.y] for p in curve.approximate(1024)]
        elif e.dxftype() == 'CIRCLE':
            points = [[e.dxf.center.x + e.dxf.radius * math.cos(i * math.tau / 1024), e.dxf.center.y + e.dxf.radius * math.sin(i * math.tau / 1024)] for i in range(1025)]
        elif e.dxftype() == 'LWPOLYLINE':
            vertices = list(e.get_points('xyb'))
            for i in range(len(vertices) if e.closed else len(vertices) - 1):
                x, y, bulge = vertices[i]
                end = Vec2(vertices[(i + 1) % len(vertices)][:2])
                if not bulge:
                    points.extend([[x, y], list(end)])
                    continue
                center, start, stop, radius = bulge_to_arc(Vec2(x, y), end, bulge)
                sweep = (stop - start) % math.tau
                points.extend([[center.x + radius * math.cos(start + sweep * j / 256), center.y + radius * math.sin(start + sweep * j / 256)] for j in range(257)])
        if points:
            refs[e.dxf.handle] = points
    result[name] = refs
(root / 'tests/fixtures/artwork/curve-oracle.json').write_text(json.dumps({'generator': 'scripts/dxf-oracle.py', 'ezdxf': ezdxf.__version__, 'files': result}, separators=(',', ':')) + '\n')
