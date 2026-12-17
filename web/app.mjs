import {filterRows,compareEditions,officialRecord,shortAct,groups,withNotes,ordered} from "./model.mjs";
const el = id=>document.getElementById(id);
const form = el("filters"), edition = el("edition"), results = el("results"), status = el("status");
const initial = new URLSearchParams(location.search), inputNames = ["q","province","act","lawText","from","to","name","year","result","ref"];
const pageSize = 8, cache = new Map();
let notes, originals, by=initial.get("by"), history, active, records, filtered = [], page = 0, sequence = 0;

function node(tag,value="") {
  const item = document.createElement(tag);
  item.textContent = value;
  return item;
}
function link(label,href) {
  const a = node("a",label);
  a.href=href;
  return a;
}
async function read(path) {
  const response = await fetch(new URL("data/"+path,import.meta.url));
  if (!response.ok) throw Error("Edition download failed");
  return response.json();
}
async function loadRecords(file) {
  if (!cache.has(file)) cache.set(file,await read(file));
  return cache.get(file);
}
function choices(id,values,label,preset) {
  const select=el(id);
  select.replaceChildren(new Option(label,""));
  for (const value of [...new Set(values)].sort()) select.add(new Option(value,value));
  if (preset && ![...select.options].some(item=>item.value===preset)) select.add(new Option(preset+" (no entries)",preset));
  select.value=preset;
}
const buttons=[...document.querySelectorAll("[data-by]")];
if(!buttons.some(b=>b.dataset.by===by))by="province";
const options=()=>Object.fromEntries(inputNames.map(key=>[key,el(key).value.trim()]));
function url(filters,anchor="matches",number=0,order=el("order").value,group=by) {
  const params=new URLSearchParams({edition:active.id});
  for(const [key,value] of Object.entries(filters))if(value)params.set(key,value);
  if(group!=="province")params.set("by",group);
  if(order!=="newest")params.set("order",order);
  if(number)params.set("page",number+1);
  return "?"+params+"#"+anchor;
}
function jump(id) {
  const target=el(id);
  target.focus({preventScroll:true});
  target.scrollIntoView({block:"start"});
}
function renderBars() {
  el("browse").hidden=!filtered.length;
  const data=groups(filtered,by);
  const max=Math.max(1,...data.map(([,n])=>n));
  for(const b of buttons)b.setAttribute("aria-pressed",String(b.dataset.by===by));
  const title={province:"offence location",act:"published law category",year:"conviction year",result:"reported court result"}[by];
  const caveat={province:"Counts reflect where the offence occurred.",act:"One entry can appear under several laws.",year:"The first and last years may be partial.",result:"Labels come from the workbook."}[by];
  el("caption").textContent=filtered.length+" of "+records.length+" entries by "+title+" · "+active.start+" to "+active.end+". "+caveat+" Choose a bar to read the cases.";
  el("bars").replaceChildren();
  for(const [key,n] of data) {
    const a=link("",url({...options(),[by]:key}));
    const label=node("span",by==="act"?shortAct(key):key);
    if(by==="act")a.title=key;
    const track=node("span"),bar=node("i");
    track.className="track";
    bar.style.width=100*n/max+"%";
    track.append(bar);
    a.append(label,track,node("strong",String(n)),node("span","›"));
    a.lastChild.setAttribute("aria-hidden","true");
    el("bars").append(a);
  }
}
function renderRow(row) {
  const card=node("article"),note=row.note;
  const title=node("h3",row.company.trim());
  const when=node("p",row.date+" · "+(row.province || "Offence location unreported")+" · "+row.result);
  when.className="record-date";
  const more=node("details");
  more.append(node("summary","Legislation and record links"));
  for(const part of row.legislation.split("|"))more.append(node("p",part.replace(/\s*\/\s*\/\s*/g," · ")));
  const related=node("div");related.className="pills";
  related.append(link("All in "+(row.province || "Unreported"),url({province:row.province || "Unreported"})),link("All in "+row.date.slice(0,4),url({year:row.date.slice(0,4)})));
  for(const act of row.acts)related.append(link(shortAct(act),url({act})));
  more.append(node("strong","Explore this edition"),related);
  card.append(when,title);
  if(note) {
    card.append(node("p",note.summary));
    const amount=node("p");amount.className="amount";
    amount.append(node("strong",note.outcome)," ordered · Sentencing date in register "+note.sentenced);
    card.append(amount);
  } else card.append(node("p",row.acts.join(" · ")),node("p","Open the federal record for the circumstances and sentence. This row has no reviewed summary yet."));
  const links=node("div");links.className="sources";
  links.append(link("Federal record "+row.ref,officialRecord(row.ref)),link("Link to this entry",url({ref:row.ref})));
  const story=note && notes.stories[row.ref];
  if(story)links.append(link(story.title,"./results/"+story.slug+"/"));
  card.append(links,more);
  return card;
}
function render() {
  results.replaceChildren();
  const start=page*pageSize,rows=filtered.slice(start,start+pageSize);
  status.textContent=filtered.length ? `${filtered.length} matching ${filtered.length===1?"entry":"entries"}. Showing ${start+1}–${start+rows.length}.` : "No matching registry entry in this edition. Try a shorter search, clear a filter or choose another edition.";
  for(const row of rows)results.append(renderRow(row));
  el("paging").hidden=filtered.length<=pageSize;
  el("prev").disabled=page===0;
  el("next").disabled=start+rows.length>=filtered.length;
  el("share").href=url(options(),"matches",page);
}
function search(requested=0) {
  if(!records)return;
  const opts=options();
  el("applied").replaceChildren();
  const labels={q:"Search",province:"Place",act:"Law",lawText:"Legislation",from:"From",to:"Through",name:"Name",year:"Year",result:"Result",ref:"Record"};
  for(const [key,value] of Object.entries(opts))if(value) {
    const label=labels[key]+" · "+(key==="act"?shortAct(value):value);
    const a=link(label+" ×",url({...opts,[key]:""}));
    a.setAttribute("aria-label","Remove filter "+label);
    el("applied").append(a);
  }
  if(Object.values(opts).some(Boolean))el("applied").append(link("Show all entries",url({})));
  el("filters-now").replaceChildren(...[...el("applied").children].map(a=>a.cloneNode(true)));
  if(opts.from && opts.to && opts.from>opts.to) {
    results.replaceChildren();el("paging").hidden=true;el("share").hidden=true;el("browse").hidden=true;
    el("show").textContent="Check dates ↓";el("period").textContent="";
    status.textContent="The starting conviction date must be on or before the ending date.";
    return;
  }
  filtered=ordered(filterRows(records,opts),el("order").value);
  page=Math.min(Math.max(0,Math.ceil(filtered.length/pageSize)-1),Number.isSafeInteger(requested)&&requested>0?requested:0);
  el("show").textContent="See "+filtered.length+" "+(filtered.length===1?"entry":"entries")+" ↓";
  el("share").hidden=false;
  el("period").textContent="Convictions from "+active.start+" to "+active.end+" · Checked "+active.checked_at.replace("T"," ").replace("Z"," UTC")+". Orders are in CAD. Amounts can include several penalties. "+(el("order").value==="amount"?"Entries without reviewed amounts appear last. ":"")+"Case notes reviewed "+notes.reviewed+".";
  renderBars();render();
}
async function selectEdition(preset={}) {
  const request=++sequence;
  const index=history.findIndex(row=>row.id===edition.value);
  active=history[index];
  records=null;
  for(const id of ["results","changes","examples","applied","bars","period"])el(id).replaceChildren();
  for(const id of ["paging","share","browse"])el(id).hidden=true;
  status.textContent="Loading the selected edition…";
  el("scope").textContent=`Checked ${active.checked_at}. Showing ${active.records} workbook rows dated ${active.start} through ${active.end} out of ${active.workbook_rows} exported rows.`;
  el("comparison").textContent="";
  try {
    const fresh=await loadRecords(active.file);
    if(request!==sequence)return;
    records=withNotes(fresh,notes.notes,originals);
    choices("province",records.map(r=>r.province || "Unreported"),"All locations",preset.province || "");
    choices("act",records.flatMap(r=>r.acts),"All legislation",preset.act || "");
    choices("result",records.map(r=>r.result),"All results",preset.result || "");
    for(const id of ["q","name","lawText","from","to","ref","year"])el(id).value=preset[id] || "";
    el("order").value=["amount","az"].includes(preset.order)?preset.order:"newest";
    el("download").href="./data/"+active.file;
    for(const [ref,label] of Object.entries(notes.examples))if(records.some(r=>r.ref===ref && r.note))el("examples").append(link(label,url({ref})));
    el("examples").prepend(link("Largest orders",url({},"matches",0,"amount")));
    search(Number(preset.page)-1);
    if(["#matches","#browse"].includes(location.hash))requestAnimationFrame(()=>jump(location.hash.slice(1)));
  } catch {
    if(request===sequence)status.textContent="This edition could not be loaded. Reload or download its data from the edition archive.";
    return;
  }
  if (!history[index+1]) {
    el("comparison").textContent="This is the first captured edition. A comparison will appear after a later successful check.";
    return;
  }
  try {
    const before=history[index+1];
    const old=await loadRecords(before.file);
    if (request!==sequence) return;
    const changes=compareEditions(old,records,active.start);
    el("comparison").textContent=`${changes.length} reference-level changes across all rows since ${before.checked_at}. A changed or missing row describes what the two publications show. A court reversal would require separate evidence.`;
    const list=document.createElement("ul");
    for (const change of changes) {
      const row=change.row;
      const item=node("li",change.kind+" · "+row.company+" · "+row.date+(change.fields ? " · "+change.fields.join(", ") : "")+" · ");
      item.append(link("Federal record "+row.ref,officialRecord(row.ref)));
      list.append(item);
    }
    el("changes").append(list);
  } catch {
    if (request===sequence) el("comparison").textContent="The preceding capture could not be loaded for comparison.";
  }
}
// Only save a search in the address bar when following a ledger filter link.
// Back then restores the previous chart, filters, sort and page in one step.
document.addEventListener("click",event=>{
  const a=event.target.closest("a");
  if(!records || !a || !a.getAttribute("href")?.startsWith("?edition=") ||
     event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey ||
     event.shiftKey || event.altKey || el("share").hidden)return;
  const anchor=a.closest("#browse")?"browse":a.closest("#matches")?"matches":"lookup";
  window.history.replaceState(null,"",url(options(),anchor,page));
});
form.addEventListener("submit",event=>{event.preventDefault();search();jump("matches")});
form.addEventListener("input",event=>{
  if(event.target===edition)return;
  el("ref").value="";
  search();
});
edition.addEventListener("change",()=>selectEdition(options()));
el("reset").addEventListener("click",()=>{for(const key of inputNames)el(key).value="";el("order").value="newest";search();el("q").focus()});
for(const [id,delta] of [["prev",-1],["next",1]])el(id).addEventListener("click",()=>{page+=delta;render();jump("matches")});
el("order").addEventListener("change",()=>search());
for(const button of buttons)button.addEventListener("click",()=>{
  by=button.dataset.by;
  search(page);
});
if (!["facilities","tap"].includes(initial.get("view"))) try {
  [history,notes]=await Promise.all([read("editions.json"),fetch(new URL("cases.json",import.meta.url)).then(r=>r.json())]);
  originals=await loadRecords(history.find(row=>row.id===notes.edition).file);
  for(const row of history)edition.add(new Option(row.checked_at.replace("T"," ").replace("Z",""),row.id));
  if(initial.has("edition") && !history.some(row=>row.id===initial.get("edition"))) { edition.selectedIndex=-1; throw Error("Unknown edition"); }
  edition.value=initial.get("edition") || history[0].id;
  el("advanced").open=["province","act","name","lawText","from","to","result"].some(k=>initial.has(k));
  await selectEdition(Object.fromEntries(initial));
} catch {
  el("advanced").open=true;
  status.textContent="The requested edition is unavailable. Choose a dated link from the edition archive.";
}
