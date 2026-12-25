# Sizes the surface photos for the game: public/art/<name>_{color,normal,arm}.jpg
import bpy, os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SIZES = {'concrete_floor_damaged_01': ('roof', 2048), 'concrete_floor_01': ('gravel', 1024), 'plastered_wall_04': ('plaster', 1024),
         'painted_plaster_wall': ('paint', 1024), 'factory_wall': ('metal', 1024), 'concrete_tiles_02': ('pavers', 1024), 'asphalt_floor': ('asphalt', 1024)}
s = bpy.context.scene.render.image_settings
s.file_format = 'JPEG'; s.color_mode = 'RGB'; s.quality = 88
bpy.context.scene.view_settings.view_transform = 'Standard'
for src, (name, size) in SIZES.items():
    for map, out in (('Diffuse', 'color'), ('nor_gl', 'normal'), ('arm', 'arm')):
        im = bpy.data.images.load(os.path.join(ROOT, 'art', 'source', src, map + '.jpg'))
        if out != 'color': im.colorspace_settings.name = 'Non-Color'
        if im.size[0] != size: im.scale(size, size)
        im.filepath_raw = os.path.join(ROOT, 'public', 'art', f'{name}_{out}.jpg'); im.file_format = 'JPEG'
        im.save(quality=90)
print('#textures done')
