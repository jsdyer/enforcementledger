import {filterRows,compareEditions,officialRecord} from "./model.mjs";
const el = id=>document.getElementById(id);
const form = el("filters"), edition = el("edition"), results = el("results"), status = el("status");
const initial = new URLSearchParams(location.search), inputNames = ["q","province","act","lawText","from","to"];
const pageSize = 8, cache = new Map();
let history, active, records, filtered = [], page = 0, sequence = 0;

function node(tag,value) {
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
function render() {
  results.replaceChildren();
  const start=page*pageSize, rows=filtered.slice(start,start+pageSize);
  status.textContent=filtered.length ? `${filtered.length} matching ${filtered.length===1?"entry":"entries"}. Showing ${start+1}–${start+rows.length}.` : "No matching registry entry in this edition. Try a shorter reported name, another location or a wider date range.";
  for (const row of rows) {
    const card=document.createElement("article");
    const when=node("p",row.date+" · "+(row.province || "Offence location unreported"));
    when.className="record-date";
    const title=node("h3",row.company);
    const more=document.createElement("details");
    more.append(node("summary","Published legislation and court result"),node("p",row.result));
    for (const part of row.legislation.split("|")) more.append(node("p",part));
    card.append(when,title,node("p",row.acts.join(" · ")),more,link("Federal record "+row.ref,officialRecord(row.ref)));
    results.append(card);
  }
  el("paging").hidden = filtered.length<=pageSize;
  el("prev").disabled = page===0;
  el("next").disabled = start+rows.length>=filtered.length;
}
function search() {
  if (!records) return;
  const options=Object.fromEntries(inputNames.map(key=>[key,el(key).value.trim()]));
  if (options.from && options.to && options.from>options.to) {
    results.replaceChildren();el("paging").hidden=true;el("share").hidden=true;
    status.textContent="The starting conviction date must be on or before the ending date.";
    return;
  }
  filtered=filterRows(records,options);
  page=0;render();
  const params=new URLSearchParams({edition:active.id});
  for (const [key,value] of Object.entries(options)) if (value) params.set(key,value);
  el("share").href="?"+params+"#lookup";
  el("share").hidden=false;
}
async function selectEdition(preset={}) {
  const request=++sequence;
  const index=history.findIndex(row=>row.id===edition.value);
  active=history[index];
  records=null;
  results.replaceChildren();el("changes").replaceChildren();el("paging").hidden=true;el("share").hidden=true;
  status.textContent="Loading the selected edition…";
  el("scope").textContent=`Checked ${active.checked_at}. Showing ${active.records} workbook rows dated ${active.start} through ${active.end} out of ${active.workbook_rows} exported rows.`;
  el("comparison").textContent="";
  try {
    const fresh=await loadRecords(active.file);
    if (request!==sequence) return;
    records=fresh;
    choices("province",records.map(r=>r.province || "Unreported"),"All locations",preset.province || "");
    choices("act",records.flatMap(r=>r.acts),"All legislation",preset.act || "");
    for (const id of ["q","lawText","from","to"]) el(id).value=preset[id] || "";
    search();
  } catch {
    if (request===sequence) status.textContent="This edition could not be loaded. Reload or download its data from the edition archive.";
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
form.addEventListener("submit",event=>{event.preventDefault();search()});
edition.addEventListener("change",()=>selectEdition());
el("reset").addEventListener("click",()=>{for (const key of inputNames) el(key).value="";search();el("q").focus()});
for (const [id,delta] of [["prev",-1],["next",1]]) el(id).addEventListener("click",()=>{page+=delta;render();status.scrollIntoView({block:"start"})});
try {
  history=await read("editions.json");
  for (const row of history) edition.add(new Option(row.checked_at.replace("T"," ").replace("Z",""),row.id));
  if (initial.has("edition") && !history.some(row=>row.id===initial.get("edition"))) throw Error("Unknown edition");
  edition.value=initial.get("edition") || history[0].id;
  await selectEdition(Object.fromEntries(initial));
} catch {
  status.textContent="The requested edition is unavailable. Choose a dated link from the edition archive.";
}
