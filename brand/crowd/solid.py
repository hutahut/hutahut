"""The solid marks: the dolls of the yard, set up and rendered in Blender (Cycles).
blender -b --factory-startup --python solid.py -- <tower|field> <dolls.json> <out.png> <size> <samples>"""
import bpy, json, math, random, sys
from mathutils import Vector
kind, src, out, size, samples = sys.argv[sys.argv.index("--") + 1:][:5]; clear = "clear" in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = "CYCLES"
pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "OPTIX"; pr.get_devices()
for d in pr.devices: d.use = d.type == "OPTIX"
sc.cycles.device = "GPU"; sc.cycles.samples = int(samples); sc.cycles.use_denoising = True
sc.render.resolution_x = sc.render.resolution_y = int(size); sc.render.film_transparent = clear; sc.view_settings.view_transform = "Khronos PBR Neutral"
def lin(h): h = h.lstrip("#"); return tuple(((c / 12.92) if c <= .04045 else ((c + .055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))) + (1,)
def mat(name, color, rough=.5, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = lin(color); b.inputs["Roughness"].default_value = rough
    for k, v in kw.items(): b.inputs[k.replace("_", " ")].default_value = v
    return m
vinyl = mat("vinyl", "#ffffff", .38, Coat_Weight=.35, Coat_Roughness=.18, Subsurface_Weight=.06); nt = vinyl.node_tree
ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = "col"; nt.links.new(ca.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
def glow(color, s):
    m = bpy.data.materials.new("glow"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new("ShaderNodeEmission"); e.inputs[0].default_value = lin(color); e.inputs[1].default_value = s; o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(e.outputs[0], o.inputs[0]); return m
def aim(o, t): o.rotation_euler = (Vector(t) - o.location).to_track_quat("-Z", "Y").to_euler()
def area(loc, t, power, sx, color="#FFFFFF"):
    l = bpy.data.lights.new("a", "AREA"); l.energy = power; l.color = lin(color)[:3]; l.size = sx; o = bpy.data.objects.new("a", l); sc.collection.objects.link(o); o.location = loc; aim(o, t)
def camera(loc, t, lens): c = bpy.data.cameras.new("c"); c.lens = lens; c.clip_end = 500; o = bpy.data.objects.new("c", c); sc.collection.objects.link(o); o.location = loc; aim(o, t); sc.camera = o
def world(color, s): w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = lin(color); bg.inputs[1].default_value = s
DOLLS = {d["h"]: d for d in json.load(open(src))}; CLOTH = {k: lin(c)[:3] for k, c in dict(red="#f2734f", amber="#f5b13d", green="#5fae7b", teal="#4aa7b5", blue="#6f8fdc", violet="#b583d6", pink="#ef8aa6", lime="#8fb84a").items()}
near = lambda a, b: sum((x - y) ** 2 for x, y in zip(a, b)) < 1e-4
def doll(h, x, y, z, turn=0, hat=None, arm=0, s=1, nod=0):
    """the site is y up and looks along +z; here z is up and the dolls look along -y"""
    d = DOLLS[h]; root = bpy.data.objects.new(h, None); sc.collection.objects.link(root); root.location = (x, y, z); root.rotation_euler = (0, 0, turn); root.scale = (s, s, s)
    old = None
    if hat:   # the cloth colour that the head wears most of
        n = {k: sum(near(q, c) for q in d["parts"][1]["c"]) for k, c in CLOTH.items()}; old = max(n, key=n.get)
    for i, p in enumerate(d["parts"]):
        v = [(a, -c, b) for a, b, c in p["v"]]; col = p["c"]
        if old and i == 1:
            o_, n_ = CLOTH[old], CLOTH[hat]; ink = lin("#2c2430")[:3]; dk = lambda c: [c[j] + (ink[j] - c[j]) * .28 for j in range(3)]
            col = [list(n_) if near(q, o_) else dk(n_) if near(q, dk(o_)) else q for q in col]
        me = bpy.data.meshes.new(h); me.from_pydata(v, [], p["f"]); me.update(); a = me.color_attributes.new("col", "FLOAT_COLOR", "POINT")
        for k, q in enumerate(col): a.data[k].color = (*q, 1)
        me.materials.append(vinyl); me.validate(); o = bpy.data.objects.new(h, me); sc.collection.objects.link(o); o.parent = root
        bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.shade_auto_smooth(angle=math.radians(50)); o.select_set(False)
        if i == 4 and arm:   # lift the arm about the shoulder
            c = Vector((.62, -.05, 1.36)); from mathutils import Matrix
            o.matrix_local = Matrix.Translation(c) @ Matrix.Rotation(arm, 4, "Y") @ Matrix.Translation(-c)
        if i == 1 and nod:
            c = Vector((0, 0, 1.42)); from mathutils import Matrix
            o.matrix_local = Matrix.Translation(c) @ Matrix.Rotation(nod, 4, "X") @ Matrix.Translation(-c)
    return root
def ground(color, back=9, size=80):
    if clear: return
    prof = [(-60, 0)] + [(back + 7 * math.sin(math.radians(a)), 7 - 7 * math.cos(math.radians(a))) for a in range(0, 91, 5)] + [(back + 7, 60)]
    v = [(x, y, z) for y, z in prof for x in (-size, size)]; me = bpy.data.meshes.new("g"); me.from_pydata(v, [], [(2*i, 2*i+1, 2*i+3, 2*i+2) for i in range(len(prof) - 1)]); me.update()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new("g", me); sc.collection.objects.link(o); me.materials.append(mat("g", color, .95))
if kind == "tower":   # three, two, one: the last one lifts the lantern
    world("#FFE3EC", .75); ground("#FF9DB8")
    W, U, B = 2.16, 2.62, 1.05
    for i, (h, t) in enumerate((("juno", .10), ("nib", 0), ("lumen", -.10))): doll(h, (i - 1) * W, 0, .12, t, {"juno": "teal", "nib": "violet", "lumen": "lime"}[h])
    for i, (h, t) in enumerate((("orrin", .08), ("kestrel", -.08))): doll(h, (i - .5) * W, B, U, t, {"orrin": "blue", "kestrel": "amber"}[h])
    doll("oda", 0, 2 * B, 2 * U, 0, "red", arm=-math.radians(140))
    hand = Vector((1.36, 2 * B - .1, 2 * U + 2.35))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.36, segments=48, ring_count=24, location=hand + Vector((0, 0, -.42))); o = bpy.context.object; o.scale = (1, 1, 1.2); o.data.materials.append(glow("#FFC33D", 2.2)); bpy.ops.object.shade_smooth()
    dark = mat("dark", "#2c2430", .4)
    for z, r, q in ((-.88, .34, .12), (.02, .30, .14)): bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=q, location=hand + Vector((0, 0, z))); bpy.context.object.data.materials.append(dark)
    l = bpy.data.lights.new("in", "POINT"); l.energy = 34; l.color = lin("#FFB84A")[:3]; l.shadow_soft_size = .3; o = bpy.data.objects.new("in", l); o.location = hand + Vector((0, -.8, -.4)); sc.collection.objects.link(o)
    area((-9, -14, 15), (0, 1, 4), 2600, 5, "#FFF6EA"); area((11, -12, 6), (0, 1, 4), 700, 8, "#FFEAF2"); area((5, 9, 14), (0, 1, 6), 260, 4)
    camera((0, -40, 7.6), (.08, 1, 4.86), 124)
if kind == "field":   # the crowd on the grass, seen from the roof: together they are a hut
    world("#EAF6FF", .7); ground("#8CCB5E", 60, 120)
    names = [n for n in DOLLS]; r = random.Random(6); W, D = 2.44, 2.16
    roof = [n for n in names if DOLLS[n]["hat"] in ("beanie", "bucket", "cap", "mushroom", "pot", "ears")]; wall = roof[:]
    seq = []
    def pick(last=[]):
        c = [n for n in roof if n not in last[-4:]]; n = r.choice(c); last.append(n); return n
    rows = [(1, "red"), (2, "red"), (3, "red"), (4, "red"), (3, "blue"), (2, "blue")]
    for j, (n, c) in enumerate(rows):
        for i in range(n):
            x = (i - (n - 1) / 2) * W if j < 5 else (-W * 1.0, W * 1.0)[i]
            doll(pick(), x, (2.5 - j) * D, 0, r.uniform(-.12, .12), c, nod=-.80)
    mat_ = mat("mat", "#FFF1C9", .9); bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -2.5 * D + .1, .03)); o = bpy.context.object; o.scale = (W * .88, 2.5, .06); o.data.materials.append(mat_)
    area((-14, -22, 36), (0, 0, 0), 13000, 16, "#FFF3DC"); area((20, -26, 20), (0, 0, 0), 2600, 14, "#DDEEFF")
    camera((0, -40, 50), (0, -.5, 1.6), 138)
sc.render.filepath = out; bpy.ops.render.render(write_still=True); print("DONE", out)
