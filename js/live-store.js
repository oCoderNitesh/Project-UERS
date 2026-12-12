// Browser database for VS Code Live Server. Transactions serialize changes across tabs.
const workspaceDB = new Promise((resolve, reject) => {
  const request = indexedDB.open('uers-operations', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('workspace');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(new Error('Browser storage could not open. Allow site storage and reload.'));
  request.onblocked = () => reject(new Error('Close older tabs of this workspace and reload.'));
});
// Register the rejection handler immediately, even before the first screen loads.
workspaceDB.catch(() => {});
const services = ['Ambulance', 'Fire', 'Police', 'Disaster Response', 'Rescue', 'Other'];
const incidentTypes = ['Medical Emergency', 'Road Accident', 'Fire', 'Police Assistance', 'Disaster', 'Rescue', 'Other'];
function routeBetween(start, end) {
  const from = roadNodes.find(n => n.name === start), to = roadNodes.find(n => n.name === end);
  if (!from || !to) throw new Error('Choose a valid graph junction.');
  const route = roadDistance(from.id, to.id);
  if (!route) throw new Error('No connected route was found.');
  return {path: route.path.map(id => roadNode(id).name), distance: Math.round(route.distance * 100) / 100};
}
function classifyIncident(incident) {
  const mapping = {'Medical Emergency':'Ambulance', 'Road Accident':'Ambulance', 'Fire':'Fire', 'Police Assistance':'Police', 'Disaster':'Disaster Response', 'Rescue':'Rescue'};
  if (mapping[incident.type]) return {service: mapping[incident.type], reason:'Matched the incident category to its response service.'};
  const rules = [['Fire', /\b(fire|smoke|burning)\b/i], ['Ambulance', /\b(injured|injury|bleeding|unconscious|medical)\b/i], ['Police', /\b(crime|theft|robbery|assault)\b/i], ['Disaster Response', /\b(flood|earthquake|cyclone)\b/i], ['Rescue', /\b(trapped|rescue|stranded)\b/i]];
  for (const [service, pattern] of rules) if (pattern.test(incident.description)) return {service, reason:'Matched description keywords; confirm the service before dispatch.'};
  return {service:'Other', reason:'No specific service matched; review the appropriate service.'};
}
function ensureSampleFleet(data, now) {
  if (data.sampleFleetVersion === 1) return false;
  const stations = [
    ['Railway Station','Ambulance','Police'], ['Gate Bazaar','Police','Other'],
    ['Courtesy Square','Ambulance','Rescue'], ['Bus Stand','Ambulance','Other'],
    ['PMEC Campus','Fire','Rescue'], ['Giri Road','Police','Disaster Response'],
    ['Town Hall','Ambulance','Police'], ['MKCG Hospital','Ambulance','Rescue'],
    ['Lochapada','Fire','Disaster Response'], ['Ring Road','Police','Other'],
    ['Aska Road','Fire','Rescue'], ['Fire Station','Fire','Disaster Response'],
    ['Market Yard','Disaster Response','Other'], ['Police HQ','Police','Other']
  ];
  const prefixes = {'Ambulance':'AMB','Fire':'FIR','Police':'POL','Rescue':'RES','Disaster Response':'DIS','Other':'OTH'};
  const crews = {'Ambulance':'2 EMTs','Fire':'5 firefighters','Police':'3 officers','Rescue':'4 rescuers','Disaster Response':'5 responders','Other':'2 support crew'};
  let added = 0;
  stations.forEach(([node,...types], index) => {
    for (const service of types) for (let number=1; number<=2; number++) {
      const id = `${prefixes[service]}-${String(index+1).padStart(2,'0')}-${number}`;
      if (data.vehicles.some(u => u.id === id)) continue;
      data.vehicles.push({id,service,node,personnel:crews[service],status:'Available',incident_id:null,route:null,started:null,arrives:null,ends:null,sample:true});
      added++;
    }
  });
  data.sampleFleetVersion = 1;
  data.logs.unshift({id:crypto.randomUUID(),created:now,operator:'System',activity:`Added ${added} sample response units across all 14 graph junctions.`,ref:'FLEET'});
  return true;
}
function databaseAction(data, path, body) {
  const now = Date.now() / 1000;
  const log = (activity, ref, operator = 'System') => data.logs.unshift({id:crypto.randomUUID(), created:now, activity, ref, operator});
  let changed = ensureSampleFleet(data, now);
  for (const unit of data.vehicles) {
    if (unit.status !== 'Busy' || unit.ends > now) continue;
    const incident = data.incidents.find(i => i.id === unit.incident_id);
    unit.node = unit.route.path.at(-1);
    if (incident) {incident.status = 'Resolved'; incident.updated = now;}
    log(`${unit.id} completed its simulated response and is available at ${unit.node}.`, unit.incident_id);
    Object.assign(unit, {status:'Available', incident_id:null, route:null, started:null, arrives:null, ends:null});
    changed = true;
  }
  const url = new URL(path, 'http://workspace.local');
  let result = {};
  if (url.pathname === '/api/recommend') {
    const incident = data.incidents.find(i => i.id === url.searchParams.get('incident'));
    if (!incident) throw new Error('Incident not found.');
    const match = classifyIncident(incident), override = url.searchParams.get('service');
    if (override) {
      if (!services.includes(override)) throw new Error('Invalid response service.');
      match.service = override; match.reason = 'Dispatcher-selected response service.';
    }
    const candidates = data.vehicles.filter(u => u.status === 'Available' && u.service === match.service)
      .map(u => ({id:u.id, node:u.node, route:routeBetween(u.node, incident.node)}))
      .sort((a,b) => a.route.distance - b.route.distance || a.id.localeCompare(b.id));
    result = {...match, candidates, recommended_id:candidates[0]?.id || null, method:'Local rule-based expert system + Dijkstra shortest path'};
  } else if (url.pathname === '/api/bootstrap') {
    result = {...data, server_time:now};
  } else if (url.pathname === '/api/vehicles' && body) {
    const prefix = String(body.id || '').trim().toUpperCase(), count = Number(body.count || 1);
    const personnel = String(body.personnel || '').trim();
    if (!services.includes(body.service) || !roadNodes.some(n => n.name === body.node)) throw new Error('Choose a service and graph junction.');
    if (!/^[A-Z0-9-]{1,24}$/.test(prefix)) throw new Error('Unit IDs must contain 1–24 letters, numbers or hyphens.');
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('Register between 1 and 100 units per batch.');
    if (!personnel || personnel.length > 100) throw new Error('Enter assigned personnel (up to 100 characters).');
    const ids = Array.from({length:count}, (_,i) => count === 1 ? prefix : `${prefix}-${String(i+1).padStart(2,'0')}`);
    if (ids.some(id => data.vehicles.some(u => u.id === id))) throw new Error('A unit ID already exists. Choose another ID or batch prefix.');
    for (const id of ids) {
      data.vehicles.push({id, service:body.service, node:body.node, personnel, status:'Available', incident_id:null, route:null, started:null, arrives:null, ends:null});
      log(`${body.service} unit ${id} registered at ${body.node}.`, id, 'Operator');
    }
    changed = true; result = {ok:true, unit_ids:ids};
  } else if (url.pathname === '/api/incidents' && body) {
    const fields = ['caller','phone','type','location','node','priority','description'];
    if (fields.some(k => typeof body[k] !== 'string' || !body[k].trim() || body[k].length > 4000)) throw new Error('Complete all incident fields (up to 4000 characters each).');
    if (!incidentTypes.includes(body.type) || !['High','Medium','Low'].includes(body.priority) || !roadNodes.some(n => n.name === body.node)) throw new Error('Invalid incident type, priority or graph junction.');
    if (!/^[0-9+() -]{7,16}$/.test(body.phone)) throw new Error('Enter a valid contact number.');
    const id = 'INC-' + crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
    data.incidents.unshift({...Object.fromEntries(fields.map(k => [k,body[k].trim()])), id, status:'Pending', unit:null, created:now, updated:now, remarks:''});
    log('Incoming call saved and forwarded to dispatch.', id, 'Call Receiver');
    changed = true; result = {ok:true, incident_id:id};
  } else if (url.pathname === '/api/dispatch' && body) {
    const incident = data.incidents.find(i => i.id === body.incident_id), unit = data.vehicles.find(u => u.id === body.vehicle_id);
    if (!incident || incident.status !== 'Pending' || !unit || unit.status !== 'Available') throw new Error('Incident or unit is no longer available. Select again.');
    if (!services.includes(body.service) || unit.service !== body.service) throw new Error('Unit must match the selected service.');
    const route = routeBetween(unit.node, incident.node), remarks = String(body.remarks || '').slice(0,4000);
    Object.assign(unit, {status:'Busy', incident_id:incident.id, route, started:now, arrives:route.distance === 0 ? now : now+120, ends:now+150});
    Object.assign(incident, {status:'Dispatched', unit:unit.id, updated:now, remarks});
    log(`${unit.id} dispatched via ${route.path.join(' → ')}. Remarks: ${remarks}`, incident.id, 'Dispatcher');
    changed = true; result = {ok:true, vehicle_id:unit.id, route};
  } else throw new Error('Unknown workspace action.');
  if (body) result.snapshot = {...data, server_time:now};
  return {result, changed};
}
async function api(path, body) {
  const db = await workspaceDB;
  return new Promise((resolve,reject) => {
    const tx = db.transaction('workspace','readwrite'), store = tx.objectStore('workspace');
    const request = store.get('records');
    let result, failure;
    request.onsuccess = () => {
      try {
        const data = request.result || {incidents:[], vehicles:[], logs:[]};
        const action = databaseAction(data,path,body);
        result = action.result;
        if (action.changed || !request.result) store.put(data,'records');
      } catch(e) {failure=e; tx.abort();}
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || new Error('Could not save records. Check browser storage space and retry.'));
    tx.onerror = () => {failure ||= new Error('Browser database error. Your changes were not saved.');};
  });
}
