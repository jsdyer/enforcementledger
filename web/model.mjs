export const officialRecord = ref => "https://environmental-protection.canada.ca/offenders-registry/Home/Record?RefNumber="+encodeURIComponent(ref);

export function plain(value) {
  return String(value ?? "").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
}

export function filterRows(records, {q="",province="",act="",lawText="",from="",to=""}={}) {
  const words = plain(q).split(" ").filter(Boolean);
  const lawWords = plain(lawText).split(" ").filter(Boolean);
  return records.filter(row =>
    words.every(word=>plain(row.company).includes(word)) &&
    lawWords.every(word=>plain(row.legislation).includes(word)) &&
    (!province || (row.province ?? "Unreported")===province) &&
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
