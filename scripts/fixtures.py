"""Generate original, deterministic metric fixtures without editor metadata."""
from pathlib import Path
root = Path(__file__).resolve().parents[1] / 'tests' / 'fixtures'
for name in ['diagonal', 'perforations']:
    rows = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">']
    for i in range(14):
        x, y = 16 + 27 * (i % 7), 24 + 46 * (i // 7)
        if name == 'diagonal':
            rows.append(f'  <path d="M{x} {y}l9 -12v20l-9 12Z"/>')
        else:
            rows.append(f'  <circle cx="{x}" cy="{y}" r="{4+i%6}"/>')
    (root / 'svg' / (name + '.svg')).write_text('\n'.join(rows + ['</svg>', '']))

def write(name, entities):
    tags = [0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1015',9,'$INSUNITS',70,4,0,'ENDSEC',0,'SECTION',2,'ENTITIES']
    for i, (kind, codes) in enumerate(entities):
        tags.extend([0,kind,5,format(256+i,'X'),100,'AcDbEntity',8,'0',100,'AcDb'+kind.title().replace('Lwpolyline','Polyline'),*codes])
    tags.extend([0,'ENDSEC',0,'EOF'])
    (root / 'artwork' / (name + '.dxf')).write_text(''.join(f'{v}\n' for v in tags))

# Each panel has four holes and a slot. One slot has a deliberate 0.0005 mm gap.
panels = []
for k in range(5):
    x = 10 + k*48
    panels.append(('LWPOLYLINE',[90,4,70,1,10,x,20,10,10,x+40,20,10,10,x+40,20,50,10,x,20,50]))
    for dx in (5,35):
        for y in (15,45):
            panels.append(('CIRCLE',[10,x+dx,20,y,40,2]))
    slot = [90,5 if k==4 else 4,70,0 if k==4 else 1,10,x+10,20,27,10,x+30,20,27,10,x+30,20,33,10,x+10,20,33]
    if k==4:
        slot.extend([10,x+10,20,27.0005])
    panels.append(('LWPOLYLINE',slot))
write('panels',panels)
curves = []
for i in range(69):
    x, y = 10 + 16*(i%10), 10 + 16*(i//10)
    if i%2:
        curves.append(('LWPOLYLINE',[90,2,70,0,10,x,20,y,42,0.5,10,x+10,20,y]))
    else:
        curves.append(('SPLINE',[70,4,71,2,72,6,73,3,74,0,40,0,40,0,40,0,40,1,40,1,40,1,41,1,41,0.75,41,1,10,x,20,y,30,0,10,x+5,20,y+10,30,0,10,x+10,20,y,30,0]))
write('curves',curves)
