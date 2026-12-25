import bpy,sys,math,mathutils
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load('D:/Vinul/Game/art/bike/source.blend') as (a,b): b.objects=a.objects
for o in b.objects: bpy.context.scene.collection.objects.link(o)
bpy.context.view_layer.update()
for o in b.objects:
    if 'street' in o.name or (o.parent and 'street' in o.parent.name): o.hide_render=True
    if o.type=='MESH' and len(o.data.polygons):
        co=[o.matrix_world@mathutils.Vector(c) for c in o.bound_box]; print(o.parent.name,o.data.materials[0].name,[round(min(c[i] for c in co),2) for i in range(3)],[round(max(c[i] for c in co),2) for i in range(3)])
sc=bpy.context.scene; sc.render.engine='BLENDER_WORKBENCH'; sc.display.shading.light='STUDIO'; sc.display.shading.color_type='MATERIAL'; sc.display.shading.show_cavity=True
for m in bpy.data.materials:
    if m.node_tree:
        for n in m.node_tree.nodes:
            if n.type=='BSDF_PRINCIPLED': m.diffuse_color=n.inputs['Base Color'].default_value
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co; sc.render.resolution_x=900; sc.render.resolution_y=600
def shot(n,p,t,l=35):
    co.location=p; co.rotation_euler=(mathutils.Vector(t)-mathutils.Vector(p)).to_track_quat('-Z','Y').to_euler(); cam.lens=l; cam.clip_start=.02; sc.render.filepath=f'D:/Vinul/Game/.check/bike/{n}.png'; bpy.ops.render.render(write_still=True)
shot('side',(2.6,-1.6,1.3),(0,0,.6)); shot('front',(-1.0,-2.0,1.25),(0,-.5,.75),45); shot('eye',(0,.55,1.62),(0,-.75,.95),22); shot('eyeb',(0,-.6,1.62),(0,.75,.95),22)
