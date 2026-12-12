"""Isolated API integration tests; never modifies the operational database."""
import unittest, tempfile, threading, json, urllib.request, urllib.error, concurrent.futures, time
from pathlib import Path
import server

class Workflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory()
        server.DB=Path(cls.temp.name)/'test.sqlite3'; server.init_db()
        cls.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        cls.base='http://127.0.0.1:'+str(cls.http.server_port)
        threading.Thread(target=cls.http.serve_forever,daemon=True).start()
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown(); cls.http.server_close(); cls.temp.cleanup()
    def request(self,path,data=None):
        req=urllib.request.Request(self.base+path,data=json.dumps(data).encode() if data is not None else None,headers={'Content-Type':'application/json'})
        try:
            with urllib.request.urlopen(req) as response:return response.status,json.load(response)
        except urllib.error.HTTPError as e:
            with e:return e.code,json.load(e)
    def test_workflow(self):
        _,initial=self.request('/api/bootstrap')
        self.assertEqual(initial['incidents'],[]); self.assertEqual(initial['vehicles'],[])
        for service in server.SERVICES:
            code,result=self.request('/api/vehicles',{'id':service.split()[0],'service':service,'node':'Railway Station','count':3,'personnel':'User-entered crew'})
            self.assertEqual(code,201,result)
        self.assertEqual(len(result['snapshot']['vehicles']),18)
        code,_=self.request('/api/vehicles',{'id':'Ambulance','service':'Ambulance','node':'Railway Station','count':3,'personnel':'Crew'})
        self.assertEqual(code,409)
        self.request('/api/vehicles',{'id':'NEAR','service':'Ambulance','node':'MKCG Hospital','count':1,'personnel':'Crew'})
        payload={'caller':'Test caller','phone':'1234567890','type':'Medical Emergency','location':'Test landmark','node':'MKCG Hospital','priority':'High','description':'Test case'}
        code,result=self.request('/api/incidents',payload); self.assertEqual(code,201,result)
        iid=result['incident_id']; self.assertEqual(len(result['snapshot']['incidents']),1)
        _,rec=self.request('/api/recommend?incident='+iid)
        self.assertEqual(rec['recommended_id'],'NEAR'); self.assertEqual(rec['candidates'][0]['route']['distance'],0)
        dispatch={'incident_id':iid,'vehicle_id':'NEAR','service':'Ambulance','remarks':'Saved remark'}
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            codes=list(pool.map(lambda _:self.request('/api/dispatch',dispatch)[0],range(2)))
        self.assertEqual(sorted(codes),[200,409])
        _,snap=self.request('/api/bootstrap')
        unit=next(u for u in snap['vehicles'] if u['id']=='NEAR')
        self.assertEqual(unit['status'],'Busy'); self.assertEqual(unit['ends']-unit['started'],150)
        self.assertEqual(snap['incidents'][0]['remarks'],'Saved remark')
        server.init_db()  # Restart initialization must preserve all rows.
        self.assertEqual(len(self.request('/api/bootstrap')[1]['vehicles']),19)
        with server.connect() as c:c.execute('UPDATE vehicles SET ends=? WHERE id=?',(time.time()-1,'NEAR'))
        _,snap=self.request('/api/bootstrap')
        unit=next(u for u in snap['vehicles'] if u['id']=='NEAR')
        self.assertEqual(unit['status'],'Available'); self.assertEqual(unit['node'],'MKCG Hospital')
        self.assertEqual(snap['incidents'][0]['status'],'Resolved')
        self.assertEqual(self.request('/api/incidents',{**payload,'node':'Unknown'})[0],400)
        self.assertEqual(self.request('/api/incidents',{})[0],400)
        self.assertEqual(self.request('/data/operations.sqlite3')[0],404)
        self.assertEqual(self.request('/backend/server.py')[0],404)
        for a in server.NODES:
            for b in server.NODES:
                route=server.shortest(a,b)
                self.assertEqual(route['path'][0],a); self.assertEqual(route['path'][-1],b)
                self.assertEqual(route['distance'],server.shortest(b,a)['distance'])
        print('PASS: empty start, 6 services, batch registration, duplicate rejection, committed snapshots, recommendation, atomic dispatch, restart persistence, 150s release, validation, private files, 196 routes.')

if __name__=='__main__':unittest.main()
