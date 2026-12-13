// One annual bar per publication period. Count rows and orders separately.
// Never replace a missing rating, year or deficient-conditions field by zero.
export const kinds = {
  inspection: "Inspection", order: "Order", industrial: "Industrial sewage",
  municipal: "Municipal / private sewage", air: "Air emissions"
};
export const examples = {
  water: [["260090363", "Toronto"], ["220006197", "Armstrong"], ["260016432", "Trout Creek"]],
  reports: [["d6867c1b622bcf", "Dundas air"], ["435b82b43616f0", "Kearney Mine"], ["53c772ba3feefb", "Shelburne sewage"]]
};
export function period(year, water) {
  return water ? year + "–" + String(year+1).slice(-2) : String(year);
}
export function normalize(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/[^a-z0-9]+/g," ").trim();
}
export function directory(sites) {
  return Object.entries(sites).map(([id,site])=>{
    const terms = new Set([id, ...site.names, site.place, site.address]);
    for (const row of site.records) {
      terms.add(kinds[row.kind]);
      for (const key of ["substance","sector","category","ministry","type","status"]) terms.add(row[key]);
    }
    return {id, site, terms:normalize([...terms].join(" ")), streams:new Set(site.records.map(r=>r.kind))};
  }).sort((a,b)=>a.site.name.localeCompare(b.site.name,"en-CA"));
}
export function findSites(index, search="", stream="") {
  const words = normalize(search).split(" ");
  return index.filter(r=>(!stream || r.streams.has(stream)) && words.every(w=>r.terms.includes(w)));
}
export function series(records,start,end,metric) {
  const points=[];
  for(let year=start; year<=end; year++) {
    const rows=records.filter(r=>r.year===year);
    const values=rows.map(r=>r.rating).filter(Number.isFinite);
    let value=null;
    if (metric==="rating") value=values.length ? Math.min(...values) : null;
    else if (rows.length) value=metric==="records" ? rows.length : rows.filter(r=>r.kind===metric).length;
    points.push({year,value,rows:rows.length});
  }
  return points;
}
export function matchingEvents(rows, year, stream) {
  return rows.filter(r=>(!year || r.year===year) && (!stream || r.kind===stream))
    .sort((a,b)=>b.year-a.year || b.date.localeCompare(a.date) || a.row-b.row);
}
export function viewLink(collection,site,metric="records",year=null,stream="") {
  const params=new URLSearchParams({view:"facilities",collection,site});
  if(metric!=="records")params.set("metric",metric);
  if(year)params.set("period",String(year));
  if(stream)params.set("stream",stream);
  return "?"+params;
}

// Display textual neighbours as their own links without combining the histories.
export function similarLabels(index,id) {
  const current=index.find(item=>item.id===id)?.site;
  if(!current?.place)return [];
  const name=normalize(current.name), place=normalize(current.place);
  return index.filter(r=>r.id!==id && normalize(r.site.place)===place && normalize(r.site.name)===name);
}
