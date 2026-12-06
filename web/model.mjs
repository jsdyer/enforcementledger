export const officialRecord = ref => "https://environmental-protection.canada.ca/offenders-registry/Home/Record?RefNumber="+encodeURIComponent(ref);

export function plain(value) {
  return String(value ?? "").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

export function filterRows(records, {q="",province="",act="",lawText="",from="",to="",result="",ref="",year="",name=""}={}) {
  const words = plain(q).split(" ").filter(Boolean);
  const lawWords = plain(lawText).split(" ").filter(Boolean);
  return records.filter(row =>
    (!ref || row.ref===ref) && (!year || row.date.startsWith(year+"-")) &&
    (!result || result===row.result) && (!name || plain(row.company).includes(plain(name))) &&
    words.every(word=>plain([row.company,row.ref,row.province,row.legislation,row.note?.outcome?.replaceAll(",",""),row.note?.summary,row.note?.outcome,row.note?.alias].join(" ")).includes(word)) &&
    lawWords.every(word=>plain(row.legislation).includes(word)) &&
    (!province || (row.province || "Unreported")===province) &&
    (!act || row.acts.includes(act)) &&
    (!from || row.date>=from) && (!to || row.date<=to));
}

const fields = {company:"reported name",date:"conviction date",province:"offence location",result:"court result",legislation:"legislative details"};

export function compareEditions(previous, current, start) {
  const old = new Map(previous.map(row=>[row.ref,row]));
  const latest = new Map(current.map(row=>[row.ref,row]));
  const changes = [];
  for (const row of current) {
    const before = old.get(row.ref);
    if (!before) changes.push({kind:"Newly present",row});
    else {
      const changed = Object.keys(fields).filter(key=>before[key]!==row[key]);
      if (changed.length) changes.push({kind:"Published fields changed",row,fields:changed.map(key=>fields[key])});
    }
  }
  for (const row of previous) {
    if (!latest.has(row.ref)) changes.push({kind:row.date<start ? "Earlier date outside new window" : "Absent from newer capture",row});
  }
  return changes;
}

const shortNames=new Map([
  ["Pollution Prevention provisions (subsection 36(3)) of the Fisheries Act","Fisheries Act · pollution"],
  ["Canadian Environmental Protection Act, 1999 (CEPA)","Environmental protection (CEPA)"],
  ["Wild Animal and Plant Protection and Regulation of International and Interprovincial Trade Act","Wildlife and plant trade"],
  ["Migratory Birds Convention Act, 1994","Migratory birds"],
]);
export const shortAct=value=>shortNames.get(value) || value;

export function groups(rows,by) {
  const counts=new Map();
  for(const row of rows) {
    const keys=by==="act"?row.acts:by==="year"?[row.date.slice(0,4)]:[row[by] || "Unreported"];
    for(const key of new Set(keys)) counts.set(key,(counts.get(key)||0)+1);
  }
  return [...counts].sort(([a,n],[b,m])=>by==="year"?b.localeCompare(a):m-n||a.localeCompare(b));
}

// Notes describe specific workbook rows. A changed filing needs a fresh review.
export function withNotes(rows,notes,reviewed) {
  const originals=new Map(reviewed.map(r=>[r.ref,r]));
  return rows.map(row=>{
    const old=originals.get(row.ref);
    if(!old || !Object.keys(fields).every(k=>old[k]===row[k]) || !notes[row.ref])return row;
    return {...row,note:notes[row.ref]};
  });
}

export function ordered(rows,order) {
  const amount=r=>r.note?Number(r.note.outcome.replace(/[$,]/g,"")):-1;
  if(order==="amount")return [...rows].sort((a,b)=>amount(b)-amount(a));
  if(order==="az")return [...rows].sort((a,b)=>a.company.localeCompare(b.company,"en-CA"));
  return rows;
}
