import glob, xml.etree.ElementTree as ET, json, sys
nodes={}; ways={}; rels={}
for f in glob.glob('tiles/*.osm'):
    r=ET.parse(f).getroot()
    for n in r.iter('node'):
        i=int(n.get('id')); t={c.get('k'):c.get('v') for c in n.iter('tag')}
        nodes[i]=(float(n.get('lat')),float(n.get('lon')),t)
    for w in r.iter('way'):
        i=int(w.get('id'));
        if i in ways: continue
        ways[i]=([int(x.get('ref')) for x in w.iter('nd')],{c.get('k'):c.get('v') for c in w.iter('tag')})
    for rl in r.iter('relation'):
        i=int(rl.get('id'))
        if i in rels: continue
        rels[i]=([(m.get('type'),int(m.get('ref')),m.get('role')) for m in rl.iter('member')],{c.get('k'):c.get('v') for c in rl.iter('tag')})
json.dump({'nodes':{k:v for k,v in nodes.items()},'ways':ways,'rels':rels},open('merged.json','w'))
print(len(nodes),len(ways),len(rels))
