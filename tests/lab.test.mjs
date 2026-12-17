import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { systems, matches, result, standard, timeline, unpack, link, series, exportRows } from "../web/lab-model.mjs";

const source=name=>JSON.parse(readFileSync(new URL("../web/lab/"+name+".json",import.meta.url)));
const index=source("index"), toronto="260090363";
const data=unpack(source("63")[toronto],index);

test("distinct source results survive on the same day and qualified values never alter the range",()=>{
  const sample={date:"2024-09-30",year:2024,unit:"UG/L",code:"",value:"2.5",flag:"N"};
  const rows=[sample,{...sample,value:"0"},{...sample,value:"100",code:"<MDL"},
    {...sample,value:"",code:"NDQU"},{...sample,value:"22",code:">",flag:"Y"}];
  const [gap,year]=timeline(rows,2023,2024);
  assert.equal(gap.low,null);
  assert.equal(gap.high,null);
  assert.deepEqual([year.low,year.high,year.below,year.other,year.measured,year.flagged.length],[0,2.5,1,2,2,1]);
  assert.equal(result(rows[2]),"Below 100 µg/L (<MDL)");
  assert.equal(result(rows[3]),"No value (NDQU)");
  assert.equal(result(rows[4]),"Above 22 µg/L");
  assert.equal(timeline(rows.slice(2),2024,2024)[0].high,null);
});

test("historical parameter limits convert separately and retain the original source text",()=>{
  assert.equal(standard({limit:".01 MG/L",unit:"UG/L"}),"10 µg/L (.01 MG/L)");
  assert.equal(standard({limit:"0.025MG/L",unit:"UG/L"}),"25 µg/L (0.025MG/L)");
  assert.equal(standard({limit:"10 UG/L",unit:"UG/L"}),"10 µg/L");
  assert.equal(standard({limit:"",unit:"MG/L"}),"None listed");
});

test("actual Toronto records are split by sample type, substance, location and fiscal year",()=>{
  const rows=series(data,0,0);
  assert.equal(rows.length,1061);
  assert.equal(series(data,0,1).length,0);
  assert.equal(series(data,8,0).length,21);
  assert.ok(series(data,0,0,rows[0].point).length<rows.length);
  const years=timeline(rows,index.start,index.end);
  assert.deepEqual(years[1].flagged.map(r=>r.value).sort().includes("73.2"),true);
  assert.equal(years.at(-1).samples[0].date,"2025-03-31");
  assert.equal(years.at(-1).samples.length,128);
  assert.equal(years.at(-1).below,33);
});

test("new system IDs work without being an example and shared links carry published choices only",()=>{
  const list=systems({...index.sites,"900000001":["Rivière Test",1,"Place"]});
  assert.equal(matches(list,"riviere 900000001")[0].id,"900000001");
  assert.equal(matches(list,"Toronto "+toronto).length,1);
  const q=new URLSearchParams(link(toronto,"Lead","DISTRIBUTED DRINKING WATER","Station A & B",2022));
  assert.equal(q.get("point"),"Station A & B");
  assert.equal(q.get("type"),"distributed-drinking-water");
  assert.equal(q.get("period"),"2022");
  assert.equal(q.has("search"),false);
});

test("CSV retains the raw result, unit, limit, flag, worksheet ID and qualifier, with formula-safe source text",()=>{
  const csv=exportRows(toronto,[{...data[0],name:'=unsafe "sample"'}],index);
  assert.ok(csv.includes('"\'=unsafe ""sample"""'));
  assert.ok(csv.includes('"0.05","UG/L",".01 MG/L","<MDL","N","25962029"'));
  assert.ok(csv.includes(index.years["2024"].sha256));
});
