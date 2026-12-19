import test from "node:test";
import assert from "node:assert/strict";
import { initializeThreeStageCycle, stageComplete, stageProgress } from "./three-stage-cycle.mjs";
function memoryStore() {
 const rows = new Map();
 return {
  rows,
  async transaction({companyId,cycleId}, fn) {
   const key=companyId+":"+cycleId;
   const snapshot=structuredClone(rows.get(key)||[]);
   const tx={
    async listTasks(){return structuredClone(rows.get(key)||[])},
    async createTask(t){const a=rows.get(key)||[];const row={...t,id:"task-"+(a.length+1)};rows.set(key,[...a,row]);return row}
   };
   try{return await fn(tx)}catch(e){rows.set(key,snapshot);throw e}
  }
 }
}
const cycle={id:"c1",empresa_id:"e1",cliente_id:"client1",contrato_id:"contract1",responsavel_id:"user1",prazo_do_mes:"2027-01-31"};
test("exactly 3 persistent stage records and reload",async()=>{
 const store=memoryStore();
 const r=await initializeThreeStageCycle({cycle,companyId:"e1",store});
 assert.equal(r.created,3);assert.deepEqual(r.tasks.map(t=>t.titulo),["Planejamento","Produção","Entrega"]);
 assert.equal(store.rows.get("e1:c1").length,3);
 assert.equal(JSON.parse(store.rows.get("e1:c1")[0].checklist).items.length,3);
 assert.equal(stageProgress(structuredClone(store.rows.get("e1:c1"))),0);
});
test("repeat without duplicates",async()=>{
 const store=memoryStore();await initializeThreeStageCycle({cycle,companyId:"e1",store});
 const r=await initializeThreeStageCycle({cycle,companyId:"e1",store});
 assert.equal(r.created,0);assert.equal(store.rows.get("e1:c1").length,3);
});
test("legacy remains intact",async()=>{
 const store=memoryStore();const old=[{id:"old",titulo:"Coletar briefing",status:"em_andamento"}];
 store.rows.set("e1:c1",structuredClone(old));
 const r=await initializeThreeStageCycle({cycle,companyId:"e1",store});
 assert.equal(r.legacy,true);assert.deepEqual(store.rows.get("e1:c1"),old);
});
test("cross-company rejected without writes",async()=>{
 const store=memoryStore();
 await assert.rejects(initializeThreeStageCycle({cycle,companyId:"e2",store}),/Cross-company/);
 assert.equal(store.rows.size,0);
});
test("checklist persists and completion requires all items",async()=>{
 const store=memoryStore();await initializeThreeStageCycle({cycle,companyId:"e1",store});
 const first=store.rows.get("e1:c1")[0];const check=JSON.parse(first.checklist);
 check.items.forEach(x=>x.done=true);first.checklist=JSON.stringify(check);
 assert.equal(stageComplete(structuredClone(first)),true);
 assert.ok(Math.abs(stageProgress(structuredClone(store.rows.get("e1:c1"))) - 100/3) < 1e-8);
});
test("missing responsible rolls back",async()=>{
 const store=memoryStore();
 await assert.rejects(initializeThreeStageCycle({cycle:{...cycle,responsavel_id:""},companyId:"e1",store}),/Missing responsible/);
 assert.deepEqual(store.rows.get("e1:c1"),[]);
});
