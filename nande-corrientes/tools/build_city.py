"""Convert downloaded OpenStreetMap tiles of Corrientes into a compact city.json for the game.
Coordinates: meters, origin at Plaza 25 de Mayo, +x = east, +z = south (north is -z)."""
import json, math, random, sys
from shapely.geometry import LineString, Polygon, box, Point
from shapely.ops import split, unary_union, linemerge
from shapely.strtree import STRtree

random.seed(1588)
d = json.load(open('merged.json'))
N, W, R = d['nodes'], d['ways'], d['rels']
LAT0, LON0 = -27.4634, -58.8396
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
def P(lat, lon): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)
LA0, LA1, LO0, LO1 = -27.488, -27.452, -58.872, -58.812
XMIN, ZMIN = P(LA1, LO0); XMAX, ZMAX = P(LA0, LO1)
BOUNDS = box(XMIN, ZMIN, XMAX, ZMAX)
print('bounds', round(XMIN), round(ZMIN), round(XMAX), round(ZMAX))

def wpts(nds):
    return [P(N[str(i)][0], N[str(i)][1]) for i in nds if str(i) in N]

# ---------- shoreline & land ----------
m, _ = R['1275954']
outer = [LineString(wpts(W[str(ref)][0])) for t, ref, role in m if t == 'way' and str(ref) in W and role == 'outer' and len(W[str(ref)][0]) > 1]
merged = linemerge(unary_union(outer))
lines = list(merged.geoms) if hasattr(merged, 'geoms') else [merged]
big = BOUNDS.buffer(400)
cands = [l.intersection(big) for l in lines]
cands = [c for c in cands if not c.is_empty]
def flatten(g):
    return list(g.geoms) if hasattr(g, 'geoms') else [g]
segs = [s for c in cands for s in flatten(c) if s.geom_type == 'LineString']
segs.sort(key=lambda s: -s.length)
plaza = Point(0, 0)
land = None
for s in segs[:6]:
    # extend line ends outward so it fully cuts the box
    c = list(s.coords)
    def ext(a, b):
        dx, dz = a[0] - b[0], a[1] - b[1]; L = math.hypot(dx, dz) or 1
        return (a[0] + dx / L * 3000, a[1] + dz / L * 3000)
    line = LineString([ext(c[0], c[1])] + c + [ext(c[-1], c[-2])])
    parts = flatten(split(big, line))
    if len(parts) >= 2:
        for p in parts:
            if p.contains(plaza):
                land = p.intersection(BOUNDS); shore = s
        if land is not None: break
print('land area km2', round(land.area / 1e6, 2), 'shore len', round(shore.length))
shore_clip = shore.intersection(BOUNDS.buffer(50))

# ---------- roads ----------
WIDTH = {'trunk': 9, 'primary': 11, 'secondary': 10, 'tertiary': 9, 'residential': 7, 'living_street': 5.5,
         'unclassified': 6.5, 'pedestrian': 8, 'trunk_link': 6.5, 'primary_link': 6.5, 'secondary_link': 6.5, 'tertiary_link': 6}
TCODE = {k: i for i, k in enumerate(WIDTH)}
node_idx = {}; node_xy = []
def nid(osm):
    if osm not in node_idx:
        x, z = P(N[str(osm)][0], N[str(osm)][1]); node_idx[osm] = len(node_xy); node_xy.append((x, z))
    return node_idx[osm]
names = []; name_idx = {}
def nmi(n):
    if not n: return -1
    if n not in name_idx: name_idx[n] = len(names); names.append(n)
    return name_idx[n]
roads = []; road_geoms = []
bb = BOUNDS.buffer(60)
for k, (nds, t) in W.items():
    hw = t.get('highway')
    if hw not in WIDTH: continue
    seq = []
    runs = []
    for i in nds:
        if str(i) not in N:
            if len(seq) > 1: runs.append(seq)
            seq = []; continue
        x, z = P(N[str(i)][0], N[str(i)][1])
        if bb.contains(Point(x, z)): seq.append(i)
        else:
            if len(seq) > 1: runs.append(seq)
            seq = []
    if len(seq) > 1: runs.append(seq)
    if not runs: continue
    name = t.get('name', '')
    w = WIDTH[hw]
    oneway = t.get('oneway') == 'yes'
    if oneway and hw in ('primary', 'secondary', 'tertiary'): w *= 0.72
    if 'Costanera' in name: w = max(w, 12 if not oneway else 9)
    bridge = 1 if t.get('bridge') == 'yes' else 0
    dirt = 1 if t.get('surface') in ('dirt', 'ground', 'unpaved', 'earth', 'sand') else 0
    flags = (1 if oneway else 0) | (2 if bridge else 0) | (4 if dirt else 0) | (8 if hw == 'pedestrian' else 0)
    for r in runs:
        ids = [nid(i) for i in r]
        roads.append([TCODE[hw], round(w * 10), flags, nmi(name)] + ids)
        road_geoms.append((LineString([node_xy[i] for i in ids]), w, hw, name, bridge))
print('roads', len(roads), 'nodes', len(node_xy))

# ---------- osm buildings, parks ----------
def zone(x, z, dshore):
    if dshore < 170 and z < 2300: return 'costa'
    if -750 < x < 1100 and -400 < z < 1000: return 'centro'
    return 'barrio'
def floors_for(zn):
    r = random.random()
    if zn == 'costa': return random.choice([6, 8, 10, 12, 14, 16, 18, 22]) if r < 0.7 else random.randint(3, 5)
    if zn == 'centro': return random.randint(9, 14) if r < 0.12 else random.randint(2, 5)
    return 1 if r < 0.68 else (2 if r < 0.95 else 3)
def style_for(zn, fl):
    if fl >= 7: return random.choice([3, 4])
    if zn == 'centro': return random.choice([1, 1, 2])
    if zn == 'costa': return random.choice([4, 2])
    return 0 if fl <= 2 else 2
buildings = []; bgeoms = []
for k, (nds, t) in W.items():
    if 'building' not in t or len(nds) < 4: continue
    pts = wpts(nds)
    if len(pts) < 4: continue
    try: poly = Polygon(pts).buffer(0)
    except Exception: continue
    if poly.is_empty or poly.area < 12 or poly.area > 40000 or not land.contains(poly.centroid): continue
    if poly.geom_type != 'Polygon': continue
    poly = poly.simplify(0.4)
    c = poly.centroid; ds = shore.distance(c); zn = zone(c.x, c.y, ds)
    if 'building:levels' in t:
        try: fl = max(1, int(float(t['building:levels'])))
        except: fl = floors_for(zn)
    elif 'height' in t:
        try: fl = max(1, round(float(t['height'].split()[0]) / 3.2))
        except: fl = floors_for(zn)
    else: fl = floors_for(zn) if poly.area > 60 else 1
    st = style_for(zn, fl)
    if t.get('amenity') == 'place_of_worship' or t.get('building') in ('church', 'cathedral'): st = 5
    buildings.append([st, fl] + [round(v * 10) for xy in list(poly.exterior.coords)[:-1] for v in xy])
    bgeoms.append(poly)
print('osm buildings', len(buildings))
PK = {'park': 0, 'garden': 0, 'pitch': 1, 'grass': 0, 'wood': 2, 'beach': 3, 'playground': 0, 'cemetery': 4, 'village_green': 0}
parks = []; pgeoms = []
for k, (nds, t) in W.items():
    kind = t.get('leisure') or t.get('landuse') or t.get('natural')
    if kind not in PK or len(nds) < 4: continue
    pts = wpts(nds)
    if len(pts) < 4: continue
    try: poly = Polygon(pts).buffer(0)
    except Exception: continue
    if poly.is_empty or poly.geom_type != 'Polygon' or poly.area < 30: continue
    poly = poly.intersection(land)
    if poly.is_empty or poly.geom_type != 'Polygon': continue
    poly = poly.simplify(0.8)
    parks.append([PK[kind]] + [round(v * 10) for xy in list(poly.exterior.coords)[:-1] for v in xy]); pgeoms.append(poly)
print('parks', len(parks))

# ---------- generated lots along streets ----------
blocked = [g.buffer(w / 2 + 2.6, cap_style=2) for g, w, hw, nm, br in road_geoms]
blocked += [b.buffer(0.8) for b in bgeoms] + [p.buffer(1) for p in pgeoms]
water = BOUNDS.difference(land).buffer(6)
tree = STRtree(blocked)
placed = []; ptree_list = []
gen = 0
LOT_TYPES = ('residential', 'tertiary', 'secondary', 'primary', 'trunk', 'living_street', 'unclassified')
def free(rect):
    if not land.contains(rect.centroid) or rect.intersects(water): return False
    for i in tree.query(rect):
        if blocked[i].intersects(rect): return False
    for p in placed_near(rect):
        if p.intersects(rect): return False
    return True
GRID = {}
def gkey(x, z): return (int(x // 40), int(z // 40))
def placed_near(rect):
    minx, minz, maxx, maxz = rect.bounds
    out = []
    for gx in range(int(minx // 40) - 1, int(maxx // 40) + 2):
        for gz in range(int(minz // 40) - 1, int(maxz // 40) + 2):
            out += GRID.get((gx, gz), [])
    return out
def add_placed(rect):
    GRID.setdefault(gkey(rect.centroid.x, rect.centroid.y), []).append(rect)
for g, w, hw, nm, br in road_geoms:
    if br or hw not in LOT_TYPES: continue
    coords = list(g.coords)
    for a, b in zip(coords, coords[1:]):
        dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz)
        if L < 8: continue
        ux, uz = dx / L, dz / L; nx, nz = -uz, ux
        for side in (-1, 1):
            s = 3.0
            while s < L - 3:
                mid = (a[0] + ux * s, a[1] + uz * s)
                ds = shore.distance(Point(mid)); zn = zone(mid[0], mid[1], ds)
                if zn == 'costa': lw, dp = random.uniform(16, 26), random.uniform(16, 24)
                elif zn == 'centro': lw, dp = random.uniform(8, 16), random.uniform(14, 24)
                else: lw, dp = random.uniform(7, 12), random.uniform(10, 18)
                if s + lw > L - 2: break
                off = w / 2 + 2.6 + dp / 2 + 0.2
                cx = a[0] + ux * (s + lw / 2) + nx * side * off; cz = a[1] + uz * (s + lw / 2) + nz * side * off
                hw2, hd = (lw - 0.6) / 2, dp / 2
                rect = Polygon([(cx + ux * sx * hw2 + nx * sz * hd, cz + uz * sx * hw2 + nz * sz * hd) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
                if random.random() < 0.06:  # empty lot / garden gap
                    s += lw; continue
                if free(rect):
                    fl = floors_for(zn); st = style_for(zn, fl)
                    if 'Abril' in nm and fl < 5 and random.random() < 0.7: st = 2
                    buildings.append([st, fl] + [round(v * 10) for xy in list(rect.exterior.coords)[:-1] for v in xy])
                    add_placed(rect); gen += 1
                    s += lw
                else:
                    s += 3
print('generated buildings', gen, 'total', len(buildings))

# ---------- Chaco side land (around roads west of the river) ----------
chaco = [g.buffer(140) for g, w, hw, nm, br in road_geoms if not br and g.centroid.x < -2300]
chaco_land = unary_union(chaco).intersection(BOUNDS).buffer(-40).buffer(40) if chaco else None
extra_land = []
if chaco_land is not None and not chaco_land.is_empty:
    for p in flatten(chaco_land):
        if p.geom_type == 'Polygon' and p.area > 2000:
            extra_land.append([round(v * 10) for xy in list(p.exterior.coords)[:-1] for v in xy])
print('chaco land polys', len(extra_land))
# ---------- places ----------
PL = {
 'plaza25': (-27.4634, -58.8396), 'casaGobierno': (-27.4638, -58.8388), 'catedral': (-27.4696, -58.8313), 'merced': (-27.4640, -58.8401),
 'teatroVera': (-27.4647, -58.8363), 'junin': (-27.4678, -58.8347), 'puerto': (-27.4611, -58.8375), 'parqueMitre': (-27.4594, -58.8294),
 'regatas': (-27.4589, -58.8303), 'bridgeEast': (-27.4748, -58.8523), 'bridgeWest': (-27.4621, -58.8692), 'libertad': (-27.4706, -58.8224),
 'cambaCua': (-27.4706, -58.8490), 'bocaUnidos': (-27.4804, -58.8529), 'plazaVera': (-27.4672, -58.8375), 'faroMitre': (-27.4588, -58.8310),
 'torreCostanera': (-27.4579, -58.8246), 'mandiyu': (-27.4865, -58.8270), 'corsodromo': (-27.4610, -58.8150), 'comisaria1': (-27.4684, -58.8420),
 'hospital': (-27.4760, -58.8196),
}
places = {k: [round(v, 1) for v in P(*ll)] for k, ll in PL.items()}
out = {
 'origin': [LAT0, LON0], 'bounds': [round(XMIN), round(ZMIN), round(XMAX), round(ZMAX)],
 'nodes': [round(v * 10) for xy in node_xy for v in xy], 'names': names, 'roads': roads,
 'buildings': buildings, 'parks': parks,
 'land': [[round(v * 10) for xy in list(land.exterior.coords)[:-1] for v in xy]] if land.geom_type == 'Polygon' else [[round(v * 10) for xy in list(p.exterior.coords)[:-1] for v in xy] for p in land.geoms],
 'land2': extra_land,
 'shore': [[round(v * 10) for xy in s.coords for v in xy] for s in flatten(shore_clip) if s.geom_type == 'LineString'],
 'places': places,
}
s = json.dumps(out, separators=(',', ':'))
open(sys.argv[1] if len(sys.argv) > 1 else 'city.json', 'w').write(s)
print('city.json bytes', len(s))
