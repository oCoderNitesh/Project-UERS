"""Persistent emergency dispatch workspace. Python standard library only."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from pathlib import Path
from contextlib import contextmanager
import sqlite3, json, threading, time, os, uuid, heapq, re

ROOT = Path(__file__).resolve().parent.parent
DB = Path(os.environ.get('UERS_DB', str(ROOT / 'data' / 'operations.sqlite3')))
HOST, PORT = '127.0.0.1', int(os.environ.get('UERS_PORT', '8765'))
DURATION = 150
SERVICES = ('Ambulance', 'Fire', 'Police', 'Disaster Response', 'Rescue', 'Other')
KINDS = ('Medical Emergency','Road Accident','Fire','Police Assistance','Disaster','Rescue','Other')
NODES = {
 'Railway Station':(19.314,84.794), 'Gate Bazaar':(19.312,84.800), 'Courtesy Square':(19.309,84.806),
 'Bus Stand':(19.315,84.812), 'PMEC Campus':(19.306,84.822), 'Giri Road':(19.306,84.795),
 'Town Hall':(19.305,84.802), 'MKCG Hospital':(19.302,84.810), 'Lochapada':(19.298,84.817),
 'Ring Road':(19.293,84.825), 'Aska Road':(19.297,84.793), 'Fire Station':(19.296,84.800),
 'Market Yard':(19.294,84.809), 'Police HQ':(19.290,84.816)
}
EDGES = [
 ('Railway Station','Gate Bazaar',2),('Gate Bazaar','Courtesy Square',2.2),('Courtesy Square','Bus Stand',2.5),('Bus Stand','PMEC Campus',1.8),
 ('PMEC Campus','Lochapada',2.4),('Lochapada','Ring Road',1.9),('Market Yard','Ring Road',2),('Lochapada','Police HQ',2.1),
 ('Market Yard','Police HQ',2.4),('MKCG Hospital','Lochapada',2.3),('Bus Stand','MKCG Hospital',2.6),('Courtesy Square','MKCG Hospital',2),
 ('Town Hall','MKCG Hospital',2.1),('Town Hall','Courtesy Square',1.7),('Gate Bazaar','Town Hall',1.6),('Railway Station','Giri Road',1.9),
 ('Giri Road','Town Hall',2.2),('Giri Road','Aska Road',2.3),('Aska Road','Fire Station',2.6),('Fire Station','Market Yard',2.2),
 ('Town Hall','Fire Station',2.4),('MKCG Hospital','Market Yard',2)
]

@contextmanager
def connect():
    c=sqlite3.connect(DB, timeout=15)
    c.row_factory=sqlite3.Row
    try:
        with c: yield c
    finally: c.close()

def init_db():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with connect() as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.executescript('''CREATE TABLE IF NOT EXISTS incidents(
          id TEXT PRIMARY KEY, caller TEXT NOT NULL, phone TEXT NOT NULL, type TEXT NOT NULL,
          location TEXT NOT NULL, node TEXT NOT NULL, description TEXT, priority TEXT NOT NULL,
          status TEXT NOT NULL, unit TEXT, created REAL NOT NULL, updated REAL NOT NULL, remarks TEXT);
        CREATE TABLE IF NOT EXISTS vehicles(id TEXT PRIMARY KEY, service TEXT NOT NULL, node TEXT NOT NULL,
          personnel TEXT, status TEXT NOT NULL, incident_id TEXT, route TEXT, started REAL, ends REAL);
        CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT, created REAL,
          operator TEXT, activity TEXT, ref TEXT);''')

def log(c, activity, ref, operator='System'):
    c.execute('INSERT INTO logs(created,operator,activity,ref) VALUES(?,?,?,?)',(time.time(),operator,activity,ref))

def shortest(start, end):
    if start not in NODES or end not in NODES: raise ValueError('Select a valid graph junction.')
    adj={n:[] for n in NODES}
    for a,b,w in EDGES: adj[a].append((b,w)); adj[b].append((a,w))
    queue=[(0,start,[start])]; visited=set()
    while queue:
        dist,node,path=heapq.heappop(queue)
        if node in visited: continue
        visited.add(node)
        if node==end: return {'path':path,'distance':round(dist,2)}
        for nxt,weight in adj[node]:
            if nxt not in visited: heapq.heappush(queue,(dist+weight,nxt,path+[nxt]))
    raise ValueError('No route connects these junctions.')

def service_for(incident):
    mapping={'Medical Emergency':'Ambulance','Road Accident':'Ambulance','Fire':'Fire',
             'Police Assistance':'Police','Disaster':'Disaster Response','Rescue':'Rescue'}
    if incident['type'] in mapping:
        return mapping[incident['type']], 'Matched the incident category to its response service.'
    description=incident['description'].lower()
    rules=[('Fire',r'\b(fire|smoke|burning)\b'),('Ambulance',r'\b(injured|injury|bleeding|unconscious|medical)\b'),
           ('Police',r'\b(crime|theft|robbery|assault)\b'),('Disaster Response',r'\b(flood|earthquake|cyclone)\b'),
           ('Rescue',r'\b(trapped|rescue|stranded)\b')]
    for service,pattern in rules:
        if re.search(pattern,description): return service,'Matched description keywords; confirm the service before dispatch.'
    return 'Other','No specific service matched; review and select the appropriate service.'

def recommend(c, incident, override=None):
    service,reason=service_for(incident)
    if override:
        if override not in SERVICES: raise ValueError('Invalid response service.')
        service=override; reason='Dispatcher-selected response service.'
    candidates=[]
    for row in c.execute('SELECT * FROM vehicles WHERE status=? AND service=?',('Available',service)):
        route=shortest(row['node'],incident['node'])
        candidates.append({'id':row['id'],'node':row['node'],'route':route})
    candidates.sort(key=lambda v:(v['route']['distance'],v['id']))
    return {'service':service,'reason':reason,'method':'Local rule-based expert system + Dijkstra shortest path',
            'candidates':candidates,'recommended_id':candidates[0]['id'] if candidates else None}

def advance():
    now=time.time()
    with connect() as c:
        c.execute('BEGIN IMMEDIATE')
        for v in c.execute('SELECT * FROM vehicles WHERE status="Busy" AND ends<=?',(now,)).fetchall():
            path=json.loads(v['route'])['path']; iid=v['incident_id']
            c.execute('UPDATE vehicles SET node=?,status="Available",incident_id=NULL,route=NULL,started=NULL,ends=NULL WHERE id=?',(path[-1],v['id']))
            c.execute('UPDATE incidents SET status="Resolved",updated=? WHERE id=?',(now,iid))
            log(c,f'{v["id"]} completed its simulated response and is available at {path[-1]}.',iid)

def snapshot():
    advance()
    with connect() as c:
        incidents=[dict(r) for r in c.execute('SELECT * FROM incidents ORDER BY created DESC')]
        vehicles=[dict(r) for r in c.execute('SELECT * FROM vehicles ORDER BY service,id')]
        logs=[dict(r) for r in c.execute('SELECT * FROM logs ORDER BY id DESC')]
    for v in vehicles:
        v['route']=json.loads(v['route']) if v['route'] else None
    return {'incidents':incidents,'vehicles':vehicles,'logs':logs,'server_time':time.time(),
            'nodes':[{'name':n,'lat':v[0],'lon':v[1]} for n,v in NODES.items()],
            'edges':[{'from':a,'to':b,'weight':w} for a,b,w in EDGES], 'services':SERVICES}

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw): super().__init__(*a,directory=str(ROOT),**kw)
    def send_json(self,obj,status=200):
        body=json.dumps(obj).encode()
        self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(body))); self.send_header('Cache-Control','no-store')
        self.end_headers(); self.wfile.write(body)
    def body(self):
        size=int(self.headers.get('Content-Length',0))
        if size>65536: raise ValueError('Request is too large.')
        data=json.loads(self.rfile.read(size) or b'{}')
        if not isinstance(data,dict): raise ValueError('Expected a JSON object.')
        return data
    def do_GET(self):
        p=urlparse(self.path); q=parse_qs(p.query)
        try:
            if p.path=='/api/health': return self.send_json({'ok':True,'tracking':'simulated','database':DB.name})
            if p.path=='/api/bootstrap': return self.send_json(snapshot())
            if p.path=='/api/route': return self.send_json(shortest(q.get('start',[''])[0],q.get('end',[''])[0]))
            if p.path=='/api/recommend':
                advance()
                with connect() as c:
                    incident=c.execute('SELECT * FROM incidents WHERE id=?',(q.get('incident',[''])[0],)).fetchone()
                    if not incident: return self.send_json({'error':'Incident not found.'},404)
                    return self.send_json(recommend(c,incident,q.get('service',[None])[0]))
            if p.path.startswith('/api/'): return self.send_json({'error':'Unknown endpoint.'},404)
            if p.path=='/favicon.ico': self.send_response(204); self.end_headers(); return
            # Only serve application assets, never databases, source or directory listings.
            if p.path not in ('/','/index.html','/js/app.js','/js/live-store.js','/css/style.css'):
                return self.send_json({'error':'Not found.'},404)
            return super().do_GET()
        except (ValueError,KeyError) as e: return self.send_json({'error':str(e)},400)
        except sqlite3.Error: return self.send_json({'error':'Database unavailable. Please retry.'},503)
    def do_POST(self):
        try:
            p=urlparse(self.path).path; data=self.body(); advance(); result={}; status=200
            with connect() as c:
                c.execute('BEGIN IMMEDIATE')
                if p=='/api/incidents':
                    fields=['caller','phone','type','location','node','priority','description']
                    if any(not isinstance(data.get(k),str) or not data[k].strip() for k in fields):
                        raise ValueError('Complete all incident fields.')
                    if any(len(data[k])>4000 for k in fields): raise ValueError('Incident field is too long.')
                    if data['node'] not in NODES or data['type'] not in KINDS or data['priority'] not in ('High','Medium','Low'):
                        raise ValueError('Invalid junction, incident type or priority.')
                    if not re.fullmatch(r'[0-9+() -]{7,16}',data['phone']): raise ValueError('Enter a valid contact number.')
                    iid='INC-'+uuid.uuid4().hex[:12].upper(); now=time.time()
                    c.execute('INSERT INTO incidents VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                        (iid,*[data[k].strip() for k in fields[:5]],data['description'].strip(),data['priority'],'Pending',None,now,now,''))
                    log(c,'Incoming call saved and forwarded to dispatch.',iid,'Call Receiver')
                    result={'incident_id':iid}; status=201
                elif p=='/api/vehicles':
                    service=data.get('service'); node=data.get('node'); prefix=str(data.get('id','')).strip().upper()
                    count=int(data.get('count',1)); personnel=str(data.get('personnel','')).strip()
                    if service not in SERVICES or node not in NODES: raise ValueError('Choose a service and graph junction.')
                    if not re.fullmatch(r'[A-Z0-9-]{1,24}',prefix): raise ValueError('Unit ID must contain 1–24 letters, numbers or hyphens.')
                    if not 1<=count<=100: raise ValueError('Register between 1 and 100 units at a time.')
                    if not personnel or len(personnel)>100: raise ValueError('Enter the assigned personnel (up to 100 characters).')
                    ids=[prefix if count==1 else f'{prefix}-{i:02}' for i in range(1,count+1)]
                    for vid in ids:
                        c.execute('INSERT INTO vehicles(id,service,node,personnel,status) VALUES(?,?,?,?,?)',(vid,service,node,personnel,'Available'))
                        log(c,f'{service} unit {vid} registered at {node}.',vid,'Operator')
                    result={'unit_ids':ids}; status=201
                elif p=='/api/dispatch':
                    incident=c.execute('SELECT * FROM incidents WHERE id=?',(data.get('incident_id'),)).fetchone()
                    unit=c.execute('SELECT * FROM vehicles WHERE id=?',(data.get('vehicle_id'),)).fetchone()
                    if not incident or incident['status']!='Pending' or not unit or unit['status']!='Available':
                        return self.send_json({'error':'Incident or unit is no longer available. Refresh and select again.'},409)
                    service=data.get('service')
                    if service not in SERVICES or unit['service']!=service: raise ValueError('Unit must match the selected response service.')
                    route=shortest(unit['node'],incident['node']); now=time.time()
                    remarks=str(data.get('remarks',''))[:4000]
                    c.execute('UPDATE vehicles SET status="Busy",incident_id=?,route=?,started=?,ends=? WHERE id=?',
                              (incident['id'],json.dumps(route),now,now+DURATION,unit['id']))
                    c.execute('UPDATE incidents SET status="Dispatched",unit=?,updated=?,remarks=? WHERE id=?',
                              (unit['id'],now,remarks,incident['id']))
                    log(c,f'{unit["id"]} dispatched via {" → ".join(route["path"])}. Remarks: {remarks}',incident['id'],'Dispatcher')
                    result={'vehicle_id':unit['id'],'route':route}
                else: return self.send_json({'error':'Unknown endpoint.'},404)
            # Transaction has committed before a second connection reads the response.
            self.send_json({'ok':True,**result,'snapshot':snapshot()},status)
        except sqlite3.IntegrityError: self.send_json({'error':'A unit ID already exists. Choose a different ID or prefix.'},409)
        except (ValueError,TypeError,KeyError) as e: self.send_json({'error':str(e)},400)
        except sqlite3.Error: self.send_json({'error':'Database unavailable. Please retry.'},503)

def simulator():
    while True:
        try: advance()
        except sqlite3.Error as e: print('[Database]',e)
        time.sleep(1)

if __name__=='__main__':
    init_db()
    try: server=ThreadingHTTPServer((HOST,PORT),Handler)
    except OSError as e:
        raise SystemExit(f'Cannot start on {HOST}:{PORT}: {e}. Close the other server or set UERS_PORT.')
    threading.Thread(target=simulator,daemon=True).start()
    print(f'UERS ready: http://{HOST}:{PORT}',flush=True)
    print('SQLite persistence enabled. Vehicle movement is simulated; response cycle: 150 seconds.',flush=True)
    import sys, webbrowser
    if '--open' in sys.argv: threading.Timer(0.5, lambda: webbrowser.open(f'http://{HOST}:{PORT}')).start()
    try: server.serve_forever()
    except KeyboardInterrupt: server.server_close()
