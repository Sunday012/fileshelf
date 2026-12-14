"""Regenerate the File Shelf app icons with Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

output = Path(__file__).resolve().parent.parent / 'public'
background, ink = '#231742', '#ede5ff'
for name, size, mask in [
    ('app-icon-180.png', 180, False), ('app-icon-192.png', 192, False),
    ('app-icon-512.png', 512, False), ('app-icon-maskable.png', 512, True),
]:
    icon = Image.new('RGB' if mask else 'RGBA', (1024, 1024), background if mask else (0, 0, 0, 0))
    draw = ImageDraw.Draw(icon)
    if not mask:
        draw.rounded_rectangle((12, 12, 1011, 1011), radius=217, fill=background)
    # Same three books and shelf as the navigation mark, padded for icon masks.
    paths = [[(3.5,17.5),(20.5,17.5)], [(6.5,14),(6.5,6.5),(9.7,6.5),(9.7,14)],
             [(10.8,14),(10.8,4.5),(14,4.5),(14,14)], [(15.2,7),(17.8,6.3),(19.8,13.8),(17.2,14.5)]]
    scale = 30 if mask else 35
    width = 37
    for path in paths:
        pts = [(round(512+(x-12)*scale), round(535+(y-11)*scale)) for x, y in path]
        draw.line(pts, fill=ink, width=width, joint='curve')
        for x, y in pts:
            draw.ellipse((x-width//2,y-width//2,x+width//2,y+width//2), fill=ink)
    icon.resize((size,size),Image.Resampling.LANCZOS).save(output / name,optimize=True)
