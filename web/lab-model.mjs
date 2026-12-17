import { normalize } from "./facility-model.mjs";

export const examples=[["260090363","Toronto"],["220008177","Pelee West Shore"],["220006197","Armstrong"]];
export const batchSize=12;
export const displayUnit=u=>u==="UG/L"?"µg/L":"mg/L";
export const slug=name=>normalize(name).replaceAll(" ","-");
export const typeTitle=name=>name==="DISTRIBUTED DRINKING WATER"?"Distribution system":
  name==="TREATED GROUND WATER"?"Treated groundwater":name==="TREATED SURFACE WATER"?"Treated surface water":name;

export function systems(sites) {
  return Object.entries(sites).map(([id,[name,count,place]])=>({
    id,name,count,place,terms:normalize([name,place,id].join(" "))
  })).sort((a,b)=>a.name.localeCompare(b.name,"en-CA")||a.id.localeCompare(b.id));
}
export function matches(list,query) {
  const words=normalize(query).split(" ").filter(Boolean);
  if(!words.length&&query.trim())return [];
  return list.filter(system=>words.every(w=>system.terms.includes(w)));
}
export function unpack(site,index) {
  return site.rows.map(([date,year,which,line,id,test,type,name,point,value,limit,code,flag])=>({
    date,year,which,line,id,test,type,name:site.names[name],point:site.points[point],
    value,limit,code,flag,unit:index.parameters[test][1]
  }));
}
export function bound(row) {
  return row.code.startsWith("<")&&row.value!=="";
}
export function exact(row) {
  return row.value!==""&&!row.code;
}
export function result(row) {
  const unit=displayUnit(row.unit), reading=row.value+" "+unit;
  if(row.value==="")return "No value"+(row.code?" ("+row.code+")":"");
  if(bound(row))return "Below "+reading+(row.code.length>1?" ("+row.code+")":"");
  if(row.code===">")return "Above "+reading;
  return row.code?reading+" ("+row.code+")":reading;
}
// Present the historical limit in the measurement's units. Never derive an exceedance.
export function standard(row) {
  if(!row.limit)return "None listed";
  const pair=row.limit.match(/^(\d*\.?\d+)\s*([UM]G\/L)$/);
  if(!pair)return row.limit;
  const multiplier=pair[2]===row.unit?1:pair[2]==="MG/L"?1000:0.001;
  const converted=Number((Number(pair[1])*multiplier).toPrecision(12));
  return converted+" "+displayUnit(row.unit)+(multiplier!==1?" ("+row.limit+")":"");
}
export function series(rows,test,type,point="") {
  return rows.filter(r=>r.test===test&&r.type===type&&(!point||r.point===point));
}
export function timeline(rows,start,end) {
  return Array.from({length:end-start+1},(_,i)=>{
    const year=start+i, samples=rows.filter(r=>r.year===year);
    const values=samples.filter(exact).map(r=>Number(r.value));
    const measured=values.length, below=samples.filter(bound).length;
    return {year,samples,measured,below,other:samples.length-below-measured,
      flagged:samples.filter(r=>r.flag.startsWith("Y")),
      low:measured?Math.min(...values):null,high:measured?Math.max(...values):null};
  });
}
export function link(site,test,type,point,year) {
  const p=new URLSearchParams({view:"tap",site});
  if(test)p.set("test",slug(test));
  if(type)p.set("type",slug(type));
  if(point)p.set("point",point);
  if(year)p.set("period",year);
  return "?"+p;
}
function cell(v) {
  const s=String(v);
  return '"'+(/^[=+@\-\t\r\n]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
}
export function exportRows(site,rows,index) {
  const grid=[["DWS #","DWS Name","Sample Date","Sample Type Name","Sample Location","Parameter Name",
    "Result","Result Units","Parameter Limit","Qualifier","Exceedance","DWIS Result Record ID",
    "Fiscal start","Workbook","Sheet","Row","Archive","Archive SHA-256"]];
  for(const r of rows) {
    const edition=index.years[r.year], file=edition.files[r.which];
    grid.push([site,r.name,r.date,index.types[r.type],r.point,index.parameters[r.test][0],r.value,
      r.unit,r.limit,r.code,r.flag,r.id,r.year,file.file,file.sheet,r.line,edition.url,edition.sha256]);
  }
  return grid.map(row=>row.map(cell).join(",")).join("\r\n")+"\r\n";
}
