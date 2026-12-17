import {kinds, examples, period, directory, findSites, series, matchingEvents, viewLink, similarLabels} from "./facility-model.mjs";

const $ = id=>document.getElementById(id);
const params = new URLSearchParams(location.search);
const site = $("site"), search = $("site-search"), collection = $("collection"), measure = $("measure");
const stream = $("site-stream"), chart = $("site-chart");
const cache = new Map();
let data, index, water, selectedYear, currentEvents, limit, request=0;
const number = n=>n.toLocaleString("en-CA");
const allKinds = ()=>water?["inspection","order"]:["air","industrial","municipal"];
function node(tag, text="", cls="") {
  const n=document.createElement(tag);
  n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function link(text, href) {
  const a=node("a",text);
  a.href=href;
  return a;
}
function optionList(field, items, value="") {
  const options=items.map(([key,label])=>new Option(label,key));
  field.replaceChildren(...options);
  if (items.some(([key])=>key===value)) field.value=value;
}
function yearLabel(year) {
  return period(year,water);
}
function share() {
  const url=viewLink(collection.value,site.value,measure.value,selectedYear,stream.value);
  $("site-link").href=url;
  // Store only the chosen published site and display settings. Never add the typed query.
  history.replaceState(null,"",url);
}
async function load(preset=new URLSearchParams()) {
  const token=++request, group=collection.value;
  water=group==="water";
  $("site-details").hidden=true;
  $("site-matches").textContent="Loading Ontario records…";
  $("site-examples").replaceChildren();
  $("search-label").textContent=water ? "Search by name or system number" : "Search by name, address or pollutant";
  search.placeholder=water?"Try Toronto or 220006197":"Try Hamilton or ammonia";
  search.value="";
  site.replaceChildren();
  search.disabled=site.disabled=stream.disabled=true;
  const options=allKinds().map(k=>[k,kinds[k]]);
  optionList(stream,[["","All record types"],...options],preset.get("stream"));
  try {
    if(!cache.has(group)) {
      const response=await fetch(new URL("facilities/"+group+".json",import.meta.url));
      if(!response.ok)throw new Error("Collection unavailable");
      const payload=await response.json();
      cache.set(group,{data:payload,index:directory(payload.sites)});
    }
    if (token!==request)return;
    ({data,index}=cache.get(group));
    search.disabled=site.disabled=stream.disabled=false;
    const picks=$("site-examples");
    picks.append(node("strong","Try"));
    for(const [id,name] of examples[group]) {
      const a=link(name,viewLink(group,id));
      a.addEventListener("click",e=>{
        if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();
        search.value=stream.value="";
        choose(id);
      });
      picks.append(a);
    }
    choose(preset.get("site")||examples[group][0][0],preset);
  } catch(err) {
    if(token!==request)return;
    $("site-matches").textContent="Ontario records could not load. Reload the page or open the original files below.";
    console.error(err);
  }
}
function choose(id="",preset=new URLSearchParams()) {
  const matches=findSites(index,search.value,stream.value);
  const valid=matches.some(r=>r.id===id);
  const badLink=preset.has("site")&&!valid;
  const title=water?"system":"site";
  $("site-matches").textContent=matches.length ?
    "Choose a "+title+" · "+number(matches.length)+" of "+number(index.length) :
    "No matching "+title+". Try fewer words or include all record types.";
  const options=matches.map(({id,site:s})=>{
    const extra=water?"DWS "+id:s.address+" · "+s.place;
    return [id,s.name+" · "+extra];
  });
  if(badLink)options.unshift(["","This site is unavailable for this collection and filter. Choose another."]);
  optionList(site,options,valid?id:"");
  site.disabled=!matches.length;
  $("site-details").hidden=!matches.length||badLink;
  if(!matches.length||badLink) {
    if(!badLink)history.replaceState(null,"","?view=facilities&collection="+collection.value);
    return;
  }
  selectSite(preset);
}
// Optional cross-link. Keep the inspection browser usable when the test index is unavailable.
let testDirectory;
async function testLink() {
  const id=site.value, a=$("site-tests");
  a.hidden=true;
  if(!water)return;
  try {
    testDirectory??=fetch(new URL("lab/index.json",import.meta.url)).then(r=>r.json());
    const tests=(await testDirectory).sites[id];
    if(!tests||!water||site.value!==id)return;
    a.textContent="Tap Water Lab · "+number(tests[1])+" test records for this system →";
    a.href="?view=tap&site="+encodeURIComponent(id);
    a.hidden=false;
  } catch {testDirectory=undefined}
}
function selectSite(preset=new URLSearchParams()) {
  const item=data.sites[site.value];
  if(!item)return;
  $("site-details").hidden=false;
  const rows=item.records;
  $("site-title").textContent=item.name;
  $("site-meta").textContent=water?["Ontario",item.place,"Drinking water system "+site.value].filter(Boolean).join(" · "):
    [item.address,item.place,"Ontario"].join(" · ");
  testLink();
  const related=$("related-sites");
  const neighbours=water?[]:similarLabels(index,site.value);
  related.hidden=!neighbours.length;
  related.replaceChildren();
  if(neighbours.length) {
    const list=node("ul");
    for(const {id,site:other} of neighbours) {
      const years=other.records.map(r=>r.year);
      const first=Math.min(...years), last=Math.max(...years);
      const span=first===last?String(first):first+"–"+last;
      const li=node("li");
      li.append(link([span,other.name,other.address].join(" · "),viewLink(collection.value,id)));
      list.append(li);
    }
    related.append(node("strong","Similar listings in the same municipality"),
      node("p","Compare the addresses before drawing conclusions. Each listing has a separate history.","hint"),list);
  }
  const summary=$("site-summary");
  summary.replaceChildren();
  const years=new Set(rows.map(r=>r.year)).size;
  const stats=[[years,"years with records","records"]];
  for(const k of allKinds()) {
    const n=rows.filter(r=>r.kind===k).length;
    if(n||water)stats.push([n,water?(k==="order"?"order rows":"inspection rows"):kinds[k]+" rows",k]);
  }
  for(const [value,label,kind] of stats) {
    const block=node(value?"button":"div");
    block.dataset.kind=kind;
    if(value) {
      block.type="button";
      block.title=kind==="records"?"Show all rows":"Show "+label;
      block.addEventListener("click",()=>{
        measure.value=measure.value===kind?"records":kind;
        selectedYear=null;
        drawChart();
      });
    }
    block.append(node("strong",number(value)),node("span",label));
    summary.append(block);
  }
  const metrics=[["records","All rows"]];
  for(const k of allKinds()) {
    if(rows.some(r=>r.kind===k))metrics.push([k,kinds[k]+" rows"]);
  }
  if(water && rows.some(r=>Number.isFinite(r.rating)))metrics.push(["rating","Lowest inspection rating (%)"]);
  optionList(measure,metrics,preset.get("metric")||stream.value||"records");
  const year=Number(preset.get("period"));
  selectedYear=Number.isInteger(year)&&year>=data.start&&year<=data.end?year:null;
  drawChart();
}
function drawChart() {
  const item=data.sites[site.value],metric=measure.value;
  const points=series(item.records,data.start,data.end,metric);
  const rating=metric==="rating";
  const max=rating?100:Math.max(1,...points.map(p=>p.value));
  $("series-heading").textContent=measure.selectedOptions[0].text+" by "+(water?"fiscal":"calendar")+" year";
  for(const b of document.querySelectorAll("#site-summary button"))
    b.setAttribute("aria-pressed",String(b.dataset.kind===metric));
  chart.replaceChildren();
  chart.style.setProperty("--periods",points.length);
  for(const {year,value,rows} of points) {
    const b=node("button","","site-bar");
    b.type="button";
    b.dataset.period=year;
    const label=yearLabel(year);
    const reading=value===null?"—":number(value)+(rating?"%":"");
    const explanation=value===null?(rows?"No rating recorded":"No record"):reading;
    b.setAttribute("aria-label",label+" · "+explanation+" · Show year");
    b.title=label+" · "+explanation;
    const track=node("span","","site-track");
    const ink=node("span");
    ink.style.setProperty("--amount",(value||0)/max*100+"%");
    if(metric==="records" && value) {
      for(const kind of allKinds()) {
        const count=item.records.filter(r=>r.year===year && r.kind===kind).length;
        if(!count)continue;
        const segment=node("i");
        segment.dataset.kind=kind;
        segment.style.flex=String(count);
        ink.append(segment);
        b.title+=" · "+count+" "+kinds[kind];
      }
      b.setAttribute("aria-label",b.title+" · Show year");
    } else ink.dataset.kind=metric;
    track.append(ink);
    b.append(node("span",reading,"site-reading"),track,node("span",label,"site-year"));
    b.addEventListener("click",()=>{
      selectedYear=selectedYear===year?null:year;
      events();
    });
    chart.append(b);
  }
  $("chart-guide").textContent="Select a year to see its records. "+
    (rating?"The scale runs from 0 to 100%. A dash means no numeric rating was published. An inspection rating does not measure drinking water quality.":
    "A dash means no row in these files. Zero means other record types were present. " +
    (water?"An inspection alone does not indicate a violation. Orders may appear separately.":"One report row can describe several exceedances. Counts cannot establish site risk."))+
    " ";
  $("chart-guide").append(link("How to read these histories","#site-methods"));
  events();
}
function events() {
  const metric=measure.value;
  const filter=allKinds().includes(metric)?metric:metric==="rating"?"inspection":"";
  const item=data.sites[site.value];
  for(const b of chart.children)b.setAttribute("aria-pressed",String(+b.dataset.period===selectedYear));
  currentEvents=matchingEvents(item.records,selectedYear,filter);
  const range=selectedYear?yearLabel(selectedYear):yearLabel(data.start)+" to "+yearLabel(data.end);
  $("event-heading").textContent=number(currentEvents.length)+" "+(filter?kinds[filter].toLowerCase()+" ":"")+"record"+
    (currentEvents.length===1?"":"s")+" · "+range;
  $("all-periods").hidden=!selectedYear;
  limit=0;
  const list=$("site-events");
  list.replaceChildren();
  if(!currentEvents.length)list.append(node("p","No matching record for this selection. Choose another year or display all rows."));
  more();
  share();
}
function more() {
  for(const row of currentEvents.slice(limit,limit+10)) {
    const article=node("article","","site-event");
    article.dataset.kind=row.kind;
    const isOrder=row.kind==="order";
    const when=water?(isOrder?"Issued ":"File closed ")+(row.date||"date unavailable") :
      row.date + (row.end && row.end!==row.date?" to "+row.end:"");
    article.append(node("span",kinds[row.kind]+" · "+yearLabel(row.year),"event-category"),
      node("h3",water?(row.type+(isOrder?"":" inspection")):row.substance),
      node("p",when,"record-date"));
    if(water) {
      article.append(node("p",row.name+" · "+row.category,"hint"));
      if(isOrder) {
        article.append(node("strong","Published status · "+(row.status||"Unspecified")),node("p",row.summary));
      } else {
        const rating=row.rating===null?"Unavailable":number(row.rating)+"%";
        const count=row.deficiencies===null?"Unreported":number(row.deficiencies);
        article.append(node("p","Final inspection rating · "+rating+"   /   Confirmed deficiencies · "+count));
      }
    } else {
      article.append(node("p",row.type+" · "+number(row.count)+" reported exceedance"+(row.count===1?"":"s")));
      const dl=node("dl");
      for(const [label,text] of [["Sector",row.sector],["Facility action",row.action],["Ministry action",row.ministry]])
        dl.append(node("dt",label),node("dd",text||"Unreported"));
      article.append(dl);
    }
    const file=data.files[row.year+"-"+row.kind];
    const source=node("p","","hint source-row");
    const archive=file.url.toLowerCase().endsWith(".zip");
    source.append(link("Ontario "+(archive?"ZIP":"CSV"),file.url),
      " · "+file.file+(file.sheet?" · "+file.sheet:"")+" · row "+row.row);
    article.append(source);
    $("site-events").append(article);
  }
  limit+=10;
  $("more-events").hidden=limit>=currentEvents.length;
}
if(params.get("view")==="facilities") {
  $("federal").hidden=true;
  $("federal-link").removeAttribute("aria-current");
  $("facilities").hidden=false;
  $("facilities-link").setAttribute("aria-current","page");
  collection.value=params.get("collection")==="reports"?"reports":"water";
  collection.addEventListener("change",()=>load());
  search.addEventListener("input",()=>choose(site.value));
  stream.addEventListener("change",()=>choose(site.value));
  site.addEventListener("change",()=>selectSite());
  measure.addEventListener("change",()=>{selectedYear=null;drawChart()});
  $("all-periods").addEventListener("click",()=>{selectedYear=null;events();measure.focus()});
  $("more-events").addEventListener("click",more);
  load(params);
}
