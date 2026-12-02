import test from "node:test";
import assert from "node:assert/strict";
import {filterRows, compareEditions, officialRecord} from "../web/model.mjs";

const a={ref:"10",company:"Exemple Québec Inc.",date:"2024-02-29",province:"Quebec",acts:["Law A","Law B"],legislation:"Law A / part|Law B / part",result:"Published result"};
const b={...a,ref:"11",company:"North Example",date:"2021-02-01",province:"Nunavut",acts:["Law B"]};

test("accent-insensitive corporate search preserves the original name and combines all filters",()=>{
  assert.deepEqual(filterRows([a,b],{q:"Quebec exemple",act:"Law B",province:"Quebec",from:a.date,to:a.date}),[a]);
  assert.equal(a.company,"Exemple Québec Inc.");
  assert.equal(filterRows([a,b],{q:"missing"}).length,0);
  assert.deepEqual(filterRows([a,b],{}),[a,b]);
});
test("legislation text includes source details kept under the Other category",()=>{
  const other={...a,acts:["Other"],legislation:"Other / / Fisheries Act / Loi sur les pêches"};
  assert.deepEqual(filterRows([a,other],{lawText:"Fisheries Act"}),[other]);
  assert.deepEqual(filterRows([a,other],{act:"Fisheries Act"}),[]);
});
test("location and legislation outside the original filters work on a new capture",()=>{
  const row={...a,ref:"12",province:null,acts:["New statute"]};
  assert.deepEqual(filterRows([a,row],{act:"New statute",province:"Unreported"}),[row]);
  assert.equal(officialRecord("12"),"https://environmental-protection.canada.ca/offenders-registry/Home/Record?RefNumber=12");
});
test("classify window exits, absences, newly present records, and altered fields separately",()=>{
  const modified={...a,province:"Ontario"}, absent={...a,ref:"13"}, added={...a,ref:"14"};
  const out=compareEditions([a,b,absent],[added,modified],"2021-03-01");
  assert.deepEqual(out.map(x=>x.kind),["Newly present","Published fields changed","Earlier date outside new window","Absent from newer capture"]);
  assert.deepEqual(out[1].fields,["offence location"]);
  assert.deepEqual(compareEditions([a],[a],"2021-03-01"),[]);
});
