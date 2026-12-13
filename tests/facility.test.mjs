import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {directory,examples,findSites,matchingEvents,period,series,viewLink,similarLabels} from "../web/facility-model.mjs";

function get(name) {
  return JSON.parse(readFileSync(new URL("../web/facilities/"+name+".json",import.meta.url)));
}
test("dated collections have an original source row for every event",()=>{
  for(const [name,expected] of [["water",11303],["reports",8235]]) {
    const {sites,files,start,end}=get(name);
    const seen=new Set();
    for(const [id,site] of Object.entries(sites)) {
      assert.match(id,name==="water"?/^\d{9}$/:/^[0-9a-f]{14}$/);
      for(const r of site.records) {
        const ref=r.year+"-"+r.kind;
        assert.match(files[ref].url,/^https:\/\/files\.ontario\.ca\//);
        assert.ok(r.year>=start && r.year<=end && r.row>1);
        assert.ok(!seen.has(ref+"-"+r.row));
        seen.add(ref+"-"+r.row);
        if(r.kind==="inspection")assert.ok(r.rating===null || (r.rating>=0 && r.rating<=100));
        if(name==="reports")assert.ok(Number.isInteger(r.count) && r.count>=0);
      }
    }
    assert.equal(seen.size,expected);
    for(const [id] of examples[name])assert.ok(sites[id]);
  }
});
test("inspection ratings never imply zero in an absent year or on an order",()=>{
  const rows=[{year:2021,kind:"inspection",rating:0},{year:2021,kind:"inspection",rating:91.6},{year:2022,kind:"order"}];
  assert.deepEqual(series(rows,2020,2022,"rating").map(p=>p.value),[null,0,null]);
  assert.deepEqual(series(rows,2020,2022,"order").map(p=>p.value),[null,0,1]);
  assert.equal(period(2024,true),"2024–25");
  assert.equal(period(2024,false),"2024");
});
test("Ontario drinking water uses the system number across name changes",()=>{
  const {sites}=get("water");
  const rows=sites["260090363"].records;
  assert.deepEqual(series(rows,2016,2018,"rating").map(r=>r.value),[85.21,80.07,100]);
  assert.equal(matchingEvents(rows,2016,"order").length,2);
  const index=directory(sites);
  assert.ok(findSites(index,"lady isabelle","order").some(s=>s.id==="260016432"));
  assert.ok(findSites(index,"Trout Creek","inspection").some(s=>s.id==="260016432"));
  assert.ok(findSites(index,"Cardiff","order").some(s=>s.id==="220001682"));
});
test("one row can describe many exceedances, and matching names do not merge sites",()=>{
  const {sites}=get("reports");
  const index=directory(sites);
  const matches=findSites(index,"Dundas Carmeuse","air");
  assert.ok(matches.length>=2);
  assert.ok(similarLabels(index,"d6867c1b622bcf").some(r=>r.id==="f7259628b007a2"));
  const rows=sites["435b82b43616f0"].records;
  assert.equal(series(rows,2017,2024,"industrial").reduce((n,p)=>n+p.value,0),317);
  assert.ok(Object.values(sites).some(s=>s.records.some(r=>r.count>1)));
  const link=new URLSearchParams(viewLink("reports","435b82b43616f0","industrial",2021));
  assert.equal(link.get("period"),"2021");
  assert.equal(link.get("collection"),"reports");
});
