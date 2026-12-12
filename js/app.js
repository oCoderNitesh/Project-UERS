
const state={incidents:[],units:[],logs:[],online:false,serverOffset:0,snapshotSignature:null,renderedSnapshotSignature:null};
function readProfile(){try{return JSON.parse(localStorage.getItem('uers-profile'))||defaults;}catch{return defaults;}}
const titles={
 dashboard:["Dashboard","Overview of calls, incidents and response resources."],
 receiver:["Call Receiver","Register incoming calls and forward incident details."],
 dispatcher:["Dispatcher","Review incidents and assign available response units."],
 units:["Available Units","Monitor response unit availability and service status."],
 incidents:["Incident History","Review incident records stored in the workspace."],
 logs:["Activity Logs","Track actions performed in this session."],
 settings:["Settings","Manage your account details and workspace preferences."]
};
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const defaults={name:"Operator",email:""};

function safe(value=""){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function toast(message){const el=$("#toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),2600);}
function applyTheme(theme){document.body.classList.toggle("dark",theme==="dark");$("#themeSelect").value=theme;localStorage.setItem("uers-theme",theme);}
function loadPreferences(){
 const theme=localStorage.getItem("uers-theme")||"light";applyTheme(theme);
 const profile=readProfile();
 $("#profileName").value=profile.name;$("#profileEmail").value=profile.email;$("#headerUser").textContent=profile.name;
 $("#incidentAlerts").checked=localStorage.getItem("uers-incident-alerts")!=="false";
 $("#dispatchAlerts").checked=localStorage.getItem("uers-dispatch-alerts")!=="false";
}
function navigate(page){
 if(!titles[page])return;
 $$(".page").forEach(p=>p.classList.toggle("active",p.id===`page-${page}`));
 $$(".nav-link").forEach(n=>n.classList.toggle("active",n.dataset.page===page));
 $("#pageTitle").textContent=titles[page][0];$("#pageSubtitle").textContent=titles[page][1];
 $("#sidebar").classList.remove("open");renderAll();
}
function priorityClass(p){return `priority-${p.toLowerCase()}`;}
function pill(s){return `<span class="pill pill-${s.toLowerCase()}">${safe(s)}</span>`;}
function renderDashboard(){
 $("#statTotal").textContent=state.incidents.length;
 $("#statActive").textContent=state.incidents.filter(i=>i.status!=="Resolved").length;
 $("#statAvailable").textContent=state.units.filter(u=>u.status==="Available").length;
 $("#statCalls").textContent=state.incidents.filter(i=>new Date(i.created*1000).toDateString()===new Date().toDateString()).length;
 $("#recentIncidentRows").innerHTML=state.incidents.slice(0,5).map(i=>`<tr><td><strong>${safe(i.id)}</strong></td><td>${safe(i.type)}</td><td>${safe(i.location)}</td><td class="priority ${priorityClass(i.priority)}">${safe(i.priority)}</td><td>${pill(i.status)}</td></tr>`).join("")||'<tr><td colspan="5" class="empty-state">No calls saved yet. Register an incoming call to begin.</td></tr>';
}
function renderUnits(){
 const q=($("#unitSearch")?.value||"").toLowerCase(),f=$("#unitFilter")?.value||"All";
 const rows=state.units.filter(u=>(f==="All"||u.service===f)&&`${u.id} ${u.location} ${u.service}`.toLowerCase().includes(q));
 $("#unitRows").innerHTML=rows.length?rows.map(u=>`<tr><td><strong>${safe(u.id)}</strong></td><td>${safe(u.service)}</td><td>${safe(u.location)}</td><td>${safe(u.personnel)}</td><td>${pill(u.status)}</td></tr>`).join(""):`<tr><td colspan="5" class="empty-state">No matching units found.</td></tr>`;
}
function renderIncidents(){
 const expanded=new Set($$("#incidentRows details[open]").map(el=>el.dataset.incident));
 const q=($("#incidentSearch")?.value||"").toLowerCase(),f=$("#incidentFilter")?.value||"All";
 const rows=state.incidents.filter(i=>(f==="All"||i.status===f)&&`${i.id} ${i.caller} ${i.type} ${i.location}`.toLowerCase().includes(q));
 $("#incidentRows").innerHTML=rows.length?rows.map(i=>`<tr><td><strong>${safe(i.id)}</strong></td><td>${safe(i.caller)}</td><td>${safe(i.type)}</td><td>${safe(i.location)}</td><td>${safe(i.time)}</td><td class="priority ${priorityClass(i.priority)}">${safe(i.priority)}</td><td>${pill(i.status)}<br><small>${safe(i.unit||"")}</small><details data-incident="${safe(i.id)}" ${expanded.has(i.id)?"open":""}><summary>Details</summary><p>${safe(i.description)}</p><p>Contact: ${safe(i.phone)}</p><p>Junction: ${safe(i.node)}</p><p>Remarks: ${safe(i.remarks||"—")}</p></details></td></tr>`).join(""):`<tr><td colspan="7" class="empty-state">No matching incidents found.</td></tr>`;
}
function renderLogs(){$("#logRows").innerHTML=state.logs.map(l=>`<tr><td>${safe(l.time)}</td><td>${safe(l.operator)}</td><td>${safe(l.activity)}</td><td><strong>${safe(l.ref)}</strong></td></tr>`).join("")||'<tr><td colspan="4" class="empty-state">Saved actions will appear here.</td></tr>';}

let mutationVersion=0;
let recommendationVersion=0, recommendationKey='', recommendations=null, refreshing=false, mutating=false;
function connection(ok,message){
 state.online=ok;
 $('#connectionStatus').textContent=ok?'Workspace ready':'Storage unavailable';
 $('#connectionDetail').textContent=ok?'Records saved in this browser':(message||'Reload to reconnect to browser storage.');
 $('#connectionBanner').textContent=ok?'Response workspace ready · your records are saved automatically':message;
 $('#connectionBanner').classList.toggle('connected',ok);
 for(const form of ['callForm','dispatchForm','unitForm'])$('#'+form+' button[type=submit]').disabled=!ok||mutating;
 if(ok)$('#dispatchForm button[type=submit]').disabled=mutating||!$('#dispatchUnit').value;
}
function snapshotSignature(data){
 return JSON.stringify([data.incidents,data.vehicles,data.logs]);
}
function accept(data){
 const signature=snapshotSignature(data);
 state.incidents=data.incidents.map(i=>({...i,time:new Date(i.created*1000).toLocaleString()}));
 state.units=data.vehicles.map(v=>({...v,location:v.node}));
 state.logs=data.logs.map(l=>({...l,time:new Date(l.created*1000).toLocaleString()}));
 state.serverOffset=data.server_time*1000-Date.now();
 state.snapshotSignature=signature;
 connection(true);
 if(signature!==state.renderedSnapshotSignature){
  renderAll();
  state.renderedSnapshotSignature=signature;
 }
}
async function refresh(){
 if(refreshing||mutating)return;
 refreshing=true;const version=mutationVersion;
 try{const data=await api('/api/bootstrap');if(version===mutationVersion&&!mutating)accept(data);}catch(e){connection(false,e.message);}finally{refreshing=false;}
}
async function mutate(form,path,body,after){
 if(mutating)return;mutationVersion++;mutating=true;connection(state.online);
 try{const result=await api(path,body);accept(result.snapshot);form.reset();await after(result);}
 catch(e){toast(e.message);}
 finally{mutating=false;connection(state.online);}
}
function renderDispatcher(){
 const pending=state.incidents.filter(i=>i.status==='Pending');
 $('#pendingList').innerHTML=pending.length?pending.map(i=>`<div class="pending-item"><div class="pending-main"><strong>${safe(i.id)} · ${safe(i.type)}</strong><small>${safe(i.node)} · ${safe(i.priority)}</small></div><button type="button" data-select-incident="${safe(i.id)}">Select</button></div>`).join(''):'<div class="empty-state">No pending incidents. Register a call to begin.</div>';
 const select=$('#dispatchIncident'),previous=select.value;
 select.innerHTML=pending.length?pending.map(i=>`<option value="${safe(i.id)}">${safe(i.id)} — ${safe(i.type)}</option>`).join(''):'<option value="">No pending incidents</option>';
 if(pending.some(i=>i.id===previous))select.value=previous;
 const key=select.value+'|'+state.units.map(u=>u.id+u.status+u.node).join(',');
 if(key!==recommendationKey){const same=key.split('|')[0]===recommendationKey.split('|')[0];recommendationKey=key;recommend(same?$('#dispatchService').value:'');}
}
async function recommend(service=''){
 const version=++recommendationVersion,id=$('#dispatchIncident').value;
 recommendations=null;$('#dispatchUnit').innerHTML='<option value="">Loading recommendations…</option>';
 $('#dispatchForm button[type=submit]').disabled=true;
 if(!id){$('#recommendation').textContent='Select a pending incident.';$('#dispatchUnit').innerHTML='<option value="">No pending incident</option>';return;}
 try{
  const result=await api('/api/recommend?incident='+encodeURIComponent(id)+(service?'&service='+encodeURIComponent(service):''));
  if(version!==recommendationVersion)return;
  recommendations=result;$('#dispatchService').value=result.service;
  $('#dispatchUnit').innerHTML=result.candidates.length?result.candidates.map((u,i)=>`<option value="${safe(u.id)}">${i===0?'Recommended · ':''}${safe(u.id)} · ${safe(u.node)} · ${u.route.distance} weight</option>`).join(''):'<option value="">No available matching units — register units or wait</option>';
  $('#dispatchUnit').value=result.recommended_id||'';
  showRecommendation();connection(state.online);
 }catch(e){if(version===recommendationVersion){$('#recommendation').textContent=e.message;$('#dispatchUnit').innerHTML='<option value="">Recommendation unavailable</option>';}}
}
function showRecommendation(){
 if(!recommendations)return;
 const result=recommendations,unit=result.candidates.find(u=>u.id===$('#dispatchUnit').value);
 $('#recommendation').innerHTML=`<strong>Dispatch assistant · ${safe(result.service)}</strong><p>${safe(result.reason)}</p>${unit?`<strong>${safe(unit.id)}</strong> · ${unit.route.distance} graph weight<p>${unit.route.path.map(safe).join(' → ')}</p><strong>${unit.route.distance===0?'Unit already at the incident junction':'Expected arrival: 02:00 · 120 seconds'}</strong>`:'<p>No available matching units. Add units in Available Units or choose another service after review.</p>'}<small>${safe(result.method)}. Operator confirmation required.</small>`;
}
function renderAll(){renderDashboard();renderUnits();renderIncidents();renderLogs();renderDispatcher();renderFleetBase();renderTrips();}
document.addEventListener('click',e=>{
 const nav=e.target.closest('[data-page],[data-go]');if(nav){e.preventDefault();navigate(nav.dataset.page||nav.dataset.go);}
 const pick=e.target.closest('[data-select-incident]');if(pick){$('#dispatchIncident').value=pick.dataset.selectIncident;recommend();}
});
$('#menuToggle').onclick=()=>$('#sidebar').classList.toggle('open');
$('#unitSearch').oninput=renderUnits;$('#unitFilter').onchange=renderUnits;
$('#incidentSearch').oninput=renderIncidents;$('#incidentFilter').onchange=renderIncidents;
$('#dispatchIncident').onchange=()=>recommend();$('#dispatchService').onchange=()=>recommend($('#dispatchService').value);
$('#dispatchUnit').onchange=()=>{showRecommendation();connection(state.online);};
$('#callForm').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;mutate(form,'/api/incidents',Object.fromEntries(new FormData(form)),async result=>{
 navigate('dispatcher');$('#dispatchIncident').value=result.incident_id;await recommend();if($('#incidentAlerts').checked)toast('Call saved. Review the recommended unit and confirm dispatch.');
});};
$('#unitForm').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;mutate(form,'/api/vehicles',Object.fromEntries(new FormData(form)),async result=>{toast(result.unit_ids.length+' units saved.');});};
$('#dispatchForm').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);mutate(form,'/api/dispatch',{incident_id:f.get('incident'),vehicle_id:f.get('unit'),service:f.get('service'),remarks:f.get('remarks')},async result=>{navigate('dashboard');requestAnimationFrame(()=>$('#fleetTracking').scrollIntoView({behavior:'smooth',block:'start'}));if($('#dispatchAlerts').checked)toast(result.vehicle_id+' dispatched. Follow its movement on the graph.');});};
$('#themeSelect').onchange=e=>applyTheme(e.target.value);
$('#profileForm').onsubmit=e=>{e.preventDefault();const profile={name:$('#profileName').value.trim(),email:$('#profileEmail').value.trim()};localStorage.setItem('uers-profile',JSON.stringify(profile));$('#headerUser').textContent=profile.name;toast('Profile saved.');};
for(const [id,key] of [['incidentAlerts','uers-incident-alerts'],['dispatchAlerts','uers-dispatch-alerts']])$('#'+id).onchange=e=>localStorage.setItem(key,e.target.checked);
$('#currentDate').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'});
// Reference road network for the Activity Logs graph (junctions and weights transcribed from the supplied screenshot).
const roadNodes = [
  {id:"railway",name:"Railway Station",x:105,y:115,type:"normal"},
  {id:"gate",name:"Gate Bazaar",x:300,y:100,type:"normal"},
  {id:"courtesy",name:"Courtesy Square",x:485,y:140,type:"normal"},
  {id:"bus",name:"Bus Stand",x:715,y:100,type:"medical"},
  {id:"pmec",name:"PMEC Campus",x:890,y:230,type:"fire"},
  {id:"giri",name:"Giri Road",x:145,y:300,type:"police"},
  {id:"town",name:"Town Hall",x:335,y:285,type:"normal"},
  {id:"mkcg",name:"MKCG Hospital",x:540,y:330,type:"medical"},
  {id:"lochapada",name:"Lochapada",x:755,y:385,type:"normal"},
  {id:"ring",name:"Ring Road",x:900,y:470,type:"normal"},
  {id:"aska",name:"Aska Road",x:110,y:495,type:"normal"},
  {id:"fire",name:"Fire Station",x:315,y:475,type:"fire"},
  {id:"market",name:"Market Yard",x:520,y:505,type:"normal"},
  {id:"police",name:"Police HQ",x:700,y:500,type:"police"}
];
const roadEdges = [
  ["railway","gate",2],["gate","courtesy",2.2],["courtesy","bus",2.5],["bus","pmec",1.8],
  ["pmec","lochapada",2.4],["lochapada","ring",1.9],["market","ring",2],["lochapada","police",2.1],
  ["market","police",2.4],["mkcg","lochapada",2.3],["bus","mkcg",2.6],["courtesy","mkcg",2],
  ["town","mkcg",2.1],["town","courtesy",1.7],["gate","town",1.6],["railway","giri",1.9],
  ["giri","town",2.2],["giri","aska",2.3],["aska","fire",2.6],["fire","market",2.2],
  ["town","fire",2.4],["mkcg","market",2]
];
function roadNode(id){return roadNodes.find(n=>n.id===id);}
function roadDistance(start,end){
 const dist=Object.fromEntries(roadNodes.map(n=>[n.id,Infinity]));
 const prev={},visited=new Set();dist[start]=0;
 while(visited.size<roadNodes.length){
   let current=null,best=Infinity;
   for(const n of roadNodes){if(!visited.has(n.id)&&dist[n.id]<best){best=dist[n.id];current=n.id;}}
   if(current===null||current===end)break;
   visited.add(current);
   for(const [a,b,w] of roadEdges){
     const next=a===current?b:b===current?a:null;
     if(next&&!visited.has(next)&&dist[current]+w<dist[next]){dist[next]=dist[current]+w;prev[next]=current;}
   }
 }
 if(!Number.isFinite(dist[end]))return null;
 const path=[];let at=end;while(at){path.unshift(at);if(at===start)break;at=prev[at];}
 return path[0]===start?{path,distance:dist[end]}:null;
}
function renderRoadGraph(route=[]){
 const svg=$("#roadGraph");if(!svg)return;
 const routeEdges=new Set(route.slice(1).map((id,i)=>[route[i],id].sort().join("|")));
 const routeNodes=new Set(route);
 const lineMarkup=roadEdges.map(([a,b,w])=>{
   const A=roadNode(a),B=roadNode(b),key=[a,b].sort().join("|"),active=routeEdges.has(key);
   const dx=B.x-A.x,dy=B.y-A.y,len=Math.hypot(dx,dy)||1;
   const mx=(A.x+B.x)/2+(dy/len)*13,my=(A.y+B.y)/2-(dx/len)*13;
   return `<g><line class="road-edge ${active?"route-edge":""}" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/><text class="edge-weight" x="${mx}" y="${my}">${w}</text></g>`;
 }).join("");
 const nodeMarkup=roadNodes.map(n=>{
   const ringType=n.type==="normal"?"":n.type;
   const active=routeNodes.has(n.id);
   return `<g class="graph-node" data-node="${n.id}" tabindex="0" role="button" aria-label="Choose ${n.name}"><circle class="node-ring ${ringType} ${active?"route-node":""}" cx="${n.x}" cy="${n.y}" r="17"/><text x="${n.x}" y="${n.y+39}">${n.name}</text></g>`;
 }).join("");
 svg.innerHTML=`${lineMarkup}${nodeMarkup}`;
 svg.querySelectorAll("[data-node]").forEach(el=>{
   const choose=()=>{const end=$("#graphEnd");if(end){end.value=el.dataset.node;findRoadRoute();}};
   el.addEventListener("click",choose);
   el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}});
 });
}
function findRoadRoute(){
 const start=$("#graphStart")?.value,end=$("#graphEnd")?.value,result=$("#graphResult");
 if(!start||!end||start===end){if(result)result.textContent="Choose two different junctions to calculate a route.";renderRoadGraph();return;}
 const answer=roadDistance(start,end);
 if(!answer){result.textContent="No connected route was found.";renderRoadGraph();return;}
 const names=answer.path.map(id=>roadNode(id).name);
 result.innerHTML=`<strong>Shortest route:</strong> ${names.join(" → ")}<br><strong>Total edge weight:</strong> ${answer.distance.toFixed(1)} units · <strong>Road segments:</strong> ${answer.path.length-1}`;
 renderRoadGraph(answer.path);
}
function initializeRoadGraph(){
 const start=$("#graphStart"),end=$("#graphEnd");if(!start||!end)return;
 const options=roadNodes.map(n=>`<option value="${n.id}">${n.name}</option>`).join("");
 start.innerHTML=options;end.innerHTML=options;start.value="railway";end.value="mkcg";
 $("#findRouteButton").addEventListener("click",findRoadRoute);
 $("#resetRouteButton").addEventListener("click",()=>{start.value="railway";end.value="mkcg";$("#graphResult").textContent="Select two junctions and calculate the shortest route. Edge weights are reproduced from the supplied graph screenshot.";renderRoadGraph();});
 renderRoadGraph();
}



const icons={'Ambulance':'🚑','Fire':'🚒','Police':'🚓','Rescue':'🚐','Disaster Response':'🚚','Other':'🚙'};
let fleetSignature='';
let tripSignature='';
function renderFleetBase(){
 const signature=state.units.map(u=>u.id+u.status+u.node+u.started).join('|');
 if(signature===fleetSignature&&$('#fleetGraph').children.length)return;
 fleetSignature=signature;
 const activeEdges=new Set(state.units.filter(u=>u.status==='Busy'&&u.route).flatMap(u=>u.route.path.slice(1).map((name,i)=>[u.route.path[i],name].sort().join('|'))));
 const roads=roadEdges.map(([a,b,w])=>{const A=roadNode(a),B=roadNode(b);return `<line class="road-edge ${activeEdges.has([A.name,B.name].sort().join('|'))?'route-edge':''}" x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}"/><text class="edge-weight" x="${(A.x+B.x)/2}" y="${(A.y+B.y)/2-10}">${w}</text>`;}).join('');
 const nodes=roadNodes.map(n=>`<circle cx="${n.x}" cy="${n.y}" r="12" fill="var(--surface)" stroke="var(--blue)" stroke-width="4"/><text class="fleet-label" x="${n.x}" y="${n.y+48}">${safe(n.name)}</text>`).join('');
 const groups=roadNodes.map(n=>{const units=state.units.filter(u=>u.status==='Available'&&u.node===n.name);return units.length?`<g transform="translate(${n.x},${n.y-25})"><title>${safe(units.map(u=>u.id+' · '+u.service).join(', '))}</title><rect x="-37" y="-16" width="74" height="24" rx="12" fill="var(--navy)"/><text text-anchor="middle" fill="white" font-size="12">${units.length} available</text></g>`:'';}).join('');
 const moving=state.units.filter(u=>u.status==='Busy').map(u=>`<g class="vehicle-marker" data-vehicle="${safe(u.id)}"><title>${safe(u.id)} · ${safe(u.service)}</title><circle r="19" fill="var(--surface)" stroke="#e47c35" stroke-width="2"/><text text-anchor="middle" dominant-baseline="central" font-size="23">${icons[u.service]}</text><text class="fleet-label" y="-28">${safe(u.id)}</text></g>`).join('');
 $('#fleetGraph').innerHTML=roads+nodes+groups+moving;
}
function position(unit,now){
 const path=unit.route.path,points=path.map(name=>roadNodes.find(n=>n.name===name));
 if(points.length===1)return points[0];
 const arrival=unit.arrives??(unit.started+120);
 const fraction=arrival<=unit.started?1:Math.min(1,Math.max(0,(now-unit.started)/(arrival-unit.started)));
 let remaining=unit.route.distance*fraction;
 for(let i=1;i<points.length;i++){
  const A=points[i-1],B=points[i],edge=roadEdges.find(([a,b])=>(a===A.id&&b===B.id)||(b===A.id&&a===B.id)),weight=edge[2];
  if(remaining<=weight){const f=remaining/weight;return {x:A.x+(B.x-A.x)*f,y:A.y+(B.y-A.y)*f};}remaining-=weight;
 }
 return points[points.length-1];
}
function formatCountdown(seconds){const n=Math.max(0,Math.ceil(seconds));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
function renderTrips(){
 const now=(Date.now()+state.serverOffset)/1000;
 const busy=state.units.filter(u=>u.status==='Busy');
 const container=$('#activeTrips');
 const signature=busy.map(u=>`${u.id}|${u.service}|${u.route?.path?.join(',')||''}`).join('|');
 if(signature!==tripSignature){
  container.innerHTML=busy.length?busy.map(u=>`<div class="trip" data-trip-id="${safe(u.id)}"><strong>${icons[u.service]} ${safe(u.id)}</strong><span>${safe(u.route.path.join(' → '))}</span><small></small></div>`).join(''):'<p class="small-note">No units on an active response. Save a call and confirm its automatically selected unit to see movement.</p>';
  tripSignature=signature;
 }
 for(const unit of busy){
  const arrival=unit.arrives??unit.started+120;
  const detail=now<arrival?`Expected arrival ${formatCountdown(arrival-now)} · ${Math.max(0,Math.ceil(arrival-now))}s`:`Arrived · on scene · available in ${Math.max(0,Math.ceil(unit.ends-now))}s`;
  const row=$$('#activeTrips .trip').find(trip=>trip.dataset.tripId===unit.id)?.querySelector('small');
  if(row)row.textContent=detail;
 }
}
function animate(){
 if(state.online){const now=(Date.now()+state.serverOffset)/1000;for(const el of $$('#fleetGraph [data-vehicle]')){const unit=state.units.find(u=>u.id===el.dataset.vehicle);if(unit?.route){const p=position(unit,now);el.setAttribute('transform',`translate(${p.x},${p.y})`);}}}
 requestAnimationFrame(animate);
}
const options='<option value="">Select graph junction</option>'+roadNodes.map(n=>`<option>${safe(n.name)}</option>`).join('');
$$('.node-options').forEach(el=>el.innerHTML=options);
$('#newUnitService').innerHTML=$('#unitFilter').innerHTML.replace('<option value="All">All services</option>','<option value="">Select service</option>');
loadPreferences();initializeRoadGraph();renderAll();
refresh();setInterval(refresh,2000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
setInterval(()=>{if(state.online)renderTrips();},1000);requestAnimationFrame(animate);
