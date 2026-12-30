import assert from 'node:assert/strict'
import test from 'node:test'
import {TablePageElement} from '@kaicreator/de-ui/table'
const table = new TablePageElement()
test('scope and page size reset remote pagination before fetching',()=>{
 const state = table.change('alpha',3,50)
 assert.equal(state.page,2)
 assert.equal(table.current(state,'alpha',50),2)
 assert.equal(table.current(state,'beta',50),0)
 assert.equal(table.current(state,'alpha',20),0)
 assert.equal(table.current(null,'alpha',50),0)
 for (const args of [['',1,20],['a',0,50],['a',1,201],['a',1.2,50]]) assert.throws(()=>table.change(...args))
 assert.throws(()=>table.current({...state,page:NaN},'alpha',50))
})
test('rows preserve host data, order and stable render keys without another page slice',()=>{
 const rows=Object.freeze([{path:'b',meta:{nested:true}},{path:'a'}])
 assert.equal(table.rows(rows,r=>r.path),rows)
 assert.throws(()=>table.rows([{id:1},{id:'1'}],r=>r.id),/BAD_ID/)
 for(const id of [undefined,NaN,' ',false,{},null]) assert.throws(()=>table.rows([{id}],r=>r.id))
 assert.throws(()=>table.rows(null,r=>r.id))
 assert.equal(table.rows([{id:0}],r=>r.id).length,1)
})
