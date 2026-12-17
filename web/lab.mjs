import {period,viewLink} from "./facility-model.mjs";
import {examples,batchSize,displayUnit,slug,typeTitle,systems,matches,unpack,result,standard,series,
  timeline,link,exportRows} from "./lab-model.mjs";

const $=key=>document.getElementById("lab-"+key);
const query=$("query"),site=$("site"),test=$("test"),type=$("type"),point=$("point");
const number=n=>n.toLocaleString("en-CA");
const fy=y=>period(y,true);
const params=new URLSearchParams(location.search);
let index,choices,allRows,selected,years,active,visible,cursor,request=0;
const partCache=new Map();
function node(tag,text="",cls="") {
  const el=document.createElement(tag);
  el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function anchor(text,href) {
  const a=node("a",text);
  a.href=href;
  return a;
}
function options(el,items,value) {
  el.replaceChildren(...items.map(([id,label])=>new Option(label,id)));
  if(items.some(([id])=>String(id)===value))el.value=value;
}
function setStatus(message="") {
  $("status").textContent=message;
  $("status").hidden=!message;
}
function systemsList(id) {
  const found=matches(choices,query.value);
  $("matches").textContent="Choose a system · "+number(found.length)+" matches";
  const items=found.map(s=>[s.id,s.name+" · "+s.id]);
  if(!found.some(s=>s.id===id))items.unshift(["",found.length?"Choose a system":"Try fewer words"]);
  options(site,items,id);
  site.disabled=!found.length;
}
function filter() {
  systemsList(site.value);
  if(!site.value) {
    request++;
    $("series").hidden=true;
    setStatus(site.disabled?"No system matched. Try a shorter name or a system number.":"Select a matching system to view its tests.");
    history.replaceState(null,"","?view=tap");
  }
}
async function read(name) {
  const response=await fetch("./lab/"+name+".json");
  if(!response.ok)throw new Error("Missing water archive");
  return response.json();
}
async function choose(preset=new URLSearchParams()) {
  const id=site.value, ticket=++request;
  $("series").hidden=true;
  if(!id) {
    setStatus("Choose a system above to see its test history.");
    history.replaceState(null,"","?view=tap");
    return;
  }
  setStatus("Opening the selected system…");
  try {
    const part=id.slice(-2);
    if(!partCache.has(part))partCache.set(part,await read(part));
    if(ticket!==request)return;
    const data=partCache.get(part)[id];
    const [name,total,place]=index.sites[id];
    if(data.rows.length!==total)throw new Error("Result totals differ");
    allRows=unpack(data,index);
    $("name").textContent=name;
    $("id").textContent=["Ontario",place,"System "+id,number(total)+" selected test records"].filter(Boolean).join(" · ");
    $("inspections").href=viewLink("water",id);
    document.getElementById("facilities-link").href=viewLink("water",id);
    const tests=index.parameters.map(([name],id)=>[id,name]).filter(([n])=>allRows.some(r=>r.test===n));
    const requested=tests.find(([,name])=>slug(name)===preset.get("test"));
    options(test,tests,String(requested?.[0]??tests[0][0]));
    const valid=pickType(preset);
    if(!valid) {
      setStatus("This series is unavailable in the selected edition. Choose a substance or sample type to start again.");
      $("series").hidden=false;
      $("results").hidden=true;
      $("status").append(" ",anchor("Reset this system",link(id)));
      return;
    }
    $("series").hidden=false;
  } catch {
    setStatus("Could not load this system’s tests. Refresh the page to try again.");
  }
}
function pickType(preset=new URLSearchParams()) {
  const types=index.types.map((name,id)=>[id,typeTitle(name)])
    .filter(([id])=>allRows.some(r=>r.test===+test.value&&r.type===id));
  const wanted=types.find(([n])=>slug(index.types[n])===preset.get("type"));
  options(type,types,String(wanted?.[0]??types[0][0]));
  return pickPoint(preset);
}
function pickPoint(preset=new URLSearchParams()) {
  const points=[...new Set(series(allRows,+test.value,+type.value).map(r=>r.point))].sort();
  const p=preset.get("point")||"";
  options(point,[["","All locations ("+points.length+")"],...points.map(k=>[k,k])],p);
  if(p!==point.value||
     preset.has("type")&&slug(index.types[type.value])!==preset.get("type")||
     preset.has("test")&&slug(index.parameters[test.value][0])!==preset.get("test"))return false;
  return draw(preset);
}
function draw(preset=new URLSearchParams()) {
  const [name,unit,description]=index.parameters[test.value];
  selected=series(allRows,+test.value,+type.value,point.value);
  years=timeline(selected,index.start,index.end);
  const chosen=preset.has("period")?years.find(y=>String(y.year)===preset.get("period")):
    years.filter(y=>y.samples.length).at(-1);
  if(!chosen)return false;
  setStatus();
  $("results").hidden=false;
  $("definition").textContent=description;
  $("range").textContent=name+" · "+typeTitle(index.types[type.value])+" · "+displayUnit(unit);
  const max=Math.max(...years.map(y=>y.high??0));
  $("caption").textContent="Yearly low to high for results without a qualifier"+(max?" on a scale from 0 to "+max+" "+displayUnit(unit):"")+
    ". Counts include all "+number(selected.length)+" test records in this series. Less-than values stay out of the range.";
  if(years.some(y=>y.flagged.length))$("caption").append(" Flagged tests are exceedances as reported by Ontario.");
  $("chart").replaceChildren();
  for(const y of years) {
    const button=node("button"), track=node("span","","lab-track");
    button.type="button";
    button.dataset.year=y.year;
    button.setAttribute("aria-controls","lab-entries");
    track.setAttribute("aria-hidden","true");
    let label="No records";
    if(y.measured) {
      const mark=node("i"), denom=max||1;
      mark.style.left=y.low/denom*100+"%";
      mark.style.width=(y.high-y.low)/denom*100+"%";
      track.append(mark);
      label=y.low===y.high?String(y.low):y.low+" – "+y.high;
    } else if(y.samples.length)label=y.below===y.samples.length?"Below bounds":"No exact values";
    const count=node("span",number(y.samples.length)+" test"+(y.samples.length===1?"":"s"));
    if(y.flagged.length)count.append(node("b",number(y.flagged.length)+" flagged","lab-flag"));
    button.append(node("span",fy(y.year)),track,node("span",label),count);
    button.addEventListener("click",()=>showYear(y,true));
    $("chart").append(button);
  }
  showYear(chosen,false,preset.get("flagged")==="1");
  return true;
}
function showYear(y,focus=false,flagged=false) {
  active=y;
  for(const b of $("chart").children)b.setAttribute("aria-pressed",String(+b.dataset.year===y.year));
  $("period").textContent=fy(y.year)+" · "+index.parameters[test.value][0]+" · "+number(y.samples.length)+" test"+(y.samples.length===1?"":"s");
  $("breakdown").replaceChildren();
  const counts=y.samples.length?number(y.measured)+" numeric readings · "+number(y.below)+" below a reported bound · "+
    number(y.other)+" other or missing · "+number(y.flagged.length)+" marked as exceedances. ":
    "No matching records for this selection. ";
  $("breakdown").append(counts,anchor("Check this year’s inspections and orders",viewLink("water",site.value,"records",y.year)));
  $("flags").hidden=!y.flagged.length||y.flagged.length===y.samples.length;
  showEntries(flagged&&!$("flags").hidden);
  if(focus)$("period").focus();
}
function showEntries(onlyFlags) {
  const url=link(site.value,index.parameters[test.value][0],index.types[type.value],point.value,active.year)+(onlyFlags?"&flagged=1":"");
  $("link").href=url;
  history.replaceState(null,"",url);
  visible=onlyFlags?active.flagged:active.samples;
  $("flags").setAttribute("aria-pressed",String(onlyFlags));
  $("flags").textContent=onlyFlags?"Show all tests for this year":"Show only reported exceedances";
  $("entries").replaceChildren();
  cursor=0;
  more();
}
function more() {
  for(const r of visible.slice(cursor,cursor+batchSize)) {
    const article=node("article"), header=node("div","","lab-line");
    header.append(node("time",r.date),node("strong",result(r)),node("span","Limit · "+standard(r)),
      node("span","Exceedance · "+(r.flag.startsWith("Y")?"Yes":"No")));
    const source=index.years[r.year], file=source.files[r.which];
    const details=node("details");
    details.append(node("summary","Source row and result ID"),node("p",r.name+" · System "+site.value),
      node("p","DWIS result "+r.id+" · "+file.sheet+" · Row "+number(r.line)),
      node("p",file.file),anchor("Ontario "+fy(r.year)+" archive (ZIP)",source.url));
    article.append(header,node("p",r.point,"hint"),details);
    $("entries").append(article);
    cursor++;
  }
  $("more").hidden=cursor>=visible.length;
}
function download() {
  const blob=new Blob([exportRows(site.value,selected,index)],{type:"text/csv;charset=utf-8"});
  const a=anchor("",URL.createObjectURL(blob));
  a.download="ontario-"+site.value+"-"+slug(index.parameters[test.value][0])+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
async function start() {
  document.getElementById("federal").hidden=true;
  document.getElementById("federal-link").removeAttribute("aria-current");
  document.getElementById("lab").hidden=false;
  document.getElementById("tap-link").setAttribute("aria-current","page");
  document.title="Tap Water Lab · Ontario water test history · CoolCode";
  document.body.classList.add("lab-view");
  try {
    index=await read("index");
    choices=systems(index.sites);
    if(index.schema!==1||index.systems!==choices.length)throw new Error("Directory mismatch");
    $("scope").textContent=number(index.count)+" distinct test records · "+number(index.systems)+" Ontario systems · "+
      index.parameters.length+" substances · "+fy(index.start)+" to "+fy(index.end)+" · Checked "+index.checked+".";
    for(const [id,title] of examples)if(Object.hasOwn(index.sites,id))$("examples").append(anchor(title,link(id)));
    const id=params.get("site")??examples[0][0];
    systemsList(id);
    query.addEventListener("input",filter);
    site.addEventListener("change",()=>choose());
    test.addEventListener("change",()=>pickType());
    type.addEventListener("change",()=>pickPoint());
    point.addEventListener("change",()=>draw());
    $("more").addEventListener("click",more);
    $("flags").addEventListener("click",()=>showEntries(visible!==active.flagged));
    $("export").addEventListener("click",download);
    $("picker").hidden=false;
    if(!site.value) {
      setStatus("This system has no matching tests in the selection. Choose another system above.");
      if(/^\d{9}$/.test(id))$("status").append(" ",anchor("Look for this system’s inspection history",viewLink("water",id)));
      return;
    }
    await choose(params);
  } catch {
    setStatus("The test directory could not be loaded. Refresh to try again or use the Ontario source below.");
  }
}
if(params.get("view")==="tap")start();
