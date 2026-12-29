import test from 'node:test'
import assert from 'node:assert/strict'
import {dagPage} from '@kaicreator/de-ui'
import {analyzeDag} from '@kaicreator/de-core/dag'
import {graph,edge,node} from '../examples/task-dag/fixtures.mjs'

test('legacy remains v1, new topology never grants execution',()=>{
  const rows=graph.nodes.map(({id,label})=>({id,label,status:'pending',dependsOn:graph.edges.filter(e=>e.to.node===id).map(e=>e.from.node)}))
  assert.deepEqual(dagPage(rows),{layers:[['A'],['B'],['C']],ready:['A'],blocked:['B','C']})
  assert.deepEqual(analyzeDag(graph).layers,dagPage(rows).layers)
  assert.equal('ready' in analyzeDag(graph),false)
})
test('cycle witness excludes blocked descendants',()=>{
  const r=analyzeDag({...graph,edges:[...graph.edges,edge('B','A')]})
  assert.deepEqual(r.blocked,['C'])
  assert.deepEqual(r.cycles[0].members.sort(),['A','B'])
  assert.equal(r.cycles[0].path[0],r.cycles[0].path.at(-1))
})

import {graphIndex} from '@kaicreator/de-core/graph'
import {applyChanges,graphDiff} from '@kaicreator/de-core/graph-change'
import {selectionIndex,bindTask,projectTasks,runCursor} from '@kaicreator/de-core/task-dag'
import {draftJournal} from '@kaicreator/de-ui/graph-editor'
import {stageProjection,stagePatch,expandedProjection,templateEdit} from '../examples/task-dag/ports.mjs'
import {spawnSync} from 'node:child_process'
const {ref}=graph
const copy=()=>structuredClone(graph)
const changed=fn=>{const g=copy();fn(g);return g}

test('stable topology, references, subgraphs, parallel ports, large chain',()=>{
  const g=changed(g=>{
    g.edges.push(edge('C','A','reference'),{...edge('A','B'),id:'control'})
  })
  const i=graphIndex(g)
  assert.deepEqual(i.walk(['C'],'up'),['C','B','A'])
  assert.equal(i.subgraph(['B']).complete,false)
  assert.deepEqual(analyzeDag(g).layers,[['A'],['B'],['C']])
  assert.deepEqual(analyzeDag({...g,nodes:[],edges:[]}).layers,[])
  const nodes=Array.from({length:1001},(_,i)=>node(String(i)))
  const edges=nodes.slice(1).map((n,i)=>edge(String(i),n.id))
  assert.equal(analyzeDag({...g,nodes,edges}).layers.length,1001)
  for(const count of [128,129])assert.equal(analyzeDag({...g,nodes:nodes.slice(0,1000),
    edges:nodes.slice(0,count).map(n=>edge(n.id,'999'))}).layers[1][0],'999')
  assert.equal(analyzeDag({...g,nodes,edges:[...edges,edge('1000','0')]}).cycles[0].members.length,1001)
})
test('invalid graph diagnostics and safe identifiers',()=>{
  for(const [fn,error] of [
    [g=>g.nodes.push(node('A')),/DUPLICATE_NODE/],
    [g=>g.edges[0].to.node='gone',/DANGLING/],
    [g=>g.edges[0].kind='unknown',/EDGE/],
    [g=>g.edges[0].to.port='out',/PORT/],
    [g=>g.nodes[0].ports[1].typeRef='other',/TYPE/],
    [g=>g.edges.push(edge('A','C','data')),/CARDINALITY/],
    [g=>g.edges.push(g.edges[0]),/DUPLICATE_EDGE/]
  ])assert.throws(()=>analyzeDag(changed(fn)),error)
  assert.equal(analyzeDag({...graph,nodes:[node('__proto__')],edges:[]}).valid,true)
  assert.equal(analyzeDag(changed(g=>g.edges.push(edge('A','A')))).valid,false)
})
test('complete candidate, deletion impact, strict command, order and CLI',()=>{
  assert.throws(()=>applyChanges(graph,[{op:'addEdge',value:edge('C','A')}]),/CYCLE/)
  assert.throws(()=>applyChanges(graph,[{op:['removeNode'],id:'A'}]),/UNSUPPORTED/)
  assert.throws(()=>applyChanges(graph,[{op:'removeNode',id:'A'}]),/DANGLING/)
  const next=applyChanges(graph,[{op:'removeNode',id:'A'},{op:'removeEdge',id:'A-B'}])
  const diff=graphDiff(graph,next)
  assert.deepEqual(diff.potential,['B']);assert.deepEqual(diff.recheck,['C'])
  assert.equal(graphDiff(graph,changed(g=>g.nodes.reverse())).changes[0].op,'reorder')
  const cli=spawnSync(process.execPath,['packages/cli/de.mjs','dag'],{input:JSON.stringify(graph)})
  assert.deepEqual(JSON.parse(cli.stdout).result,analyzeDag(graph))
})
test('R04/R11 selection is exact, including attempts, side and graph version',()=>{
  const run={nodeId:'A',ref,projection:'run',runId:'r',attemptId:'1'}
  const diff={nodeId:'A',ref,projection:'diff',reviewId:'x',side:'before'}
  const decode=selectionIndex(graph,[run,diff])
  assert.deepEqual(decode(run),run)
  for(const value of [{...run,attemptId:'2'},{...run,ref:{...ref,scope:'x'}},{...diff,side:'after'},
    {...diff,side:null},{...run,runId:null},{...run,side:'before'}])assert.throws(()=>decode(value))
  const state={nodeId:'A',id:'i',definitionId:'def',version:'v1',contextVersion:'1'}
  const b={ref,nodeId:'A',externalTaskRef:'task',instanceId:'i',contextVersion:'1',definition:{id:'def',version:'v1'},round:2,conversationId:'thread'}
  assert.equal(bindTask(graph,b,state,b).round,2)
  assert.throws(()=>bindTask(graph,{...b,round:1},state,b),/REGISTRATION/)
})
test('R01/R05 input revisions, removed bindings, unknown facts and independent stop',()=>{
  const grant={status:'ready',validity:'current',attemptId:'a',gate:'satisfied',authorized:true,observe:false,reasons:[],actions:['run']}
  const a={...grant,nodeId:'A',outputs:{out:{version:'2',artifact:'p'}}}
  const b={...grant,nodeId:'B',bindingVersion:'b',inputs:{in:{'A-B':{node:'A',port:'out',version:'1',artifact:'p',bindingVersion:'b'}}}}
  const o={ref,sourceDigest:graph.sourceDigest,complete:true,current:true,mode:'monitor',online:true,runId:'r',rows:[a,b]}
  const result=()=>projectTasks(graph,o)[1]
  assert.equal(result().validity,'stale');assert.deepEqual(result().actions,[])
  b.inputs.in['A-B'].version='2'
  assert.deepEqual(result().actions,['run'])
  assert.equal(projectTasks(changed(g=>g.edges.shift()),o)[1].validity,'stale')
  for(const key of ['status','authorized','observe','attemptId','reasons','gate','bindingVersion']){
    const old=b[key];delete b[key];assert.deepEqual(result().actions,[]);b[key]=old
  }
  b.status='running';b.actions=['pause'];b.validity='stale'
  assert.deepEqual(result().actions,['pause'])
  o.online=false;assert.deepEqual(result().actions,[])
})
test('event gap sticks until snapshot reload',()=>{
  const accept=runCursor(ref,'r')
  assert.deepEqual([1,1,3,2].map(sequence=>accept({ref,runId:'r',sequence})),['apply','duplicate','reload','reload'])
})
test('R12 edits and late replies remain local to the request and revision',()=>{
  const j=draftJournal(),open=nodeId=>j.slot('actor',{ref,nodeId,projection:'source'},'thread')
  const b=open('B');b.edit('draft');b.begin('req');b.edit('new')
  open('A').edit('different')
  assert.equal(b.settle('req','applied'),false)
  assert.equal(open('A').read().value,'different')
  assert.equal(open('B').read().value,'new')
  assert.equal(b.undo().value,'draft');assert.equal(b.redo().value,'new')
})
test('stage port preserves all seven host operations and host review gate',()=>{
  const scope={projectId:'p',versionId:'v',phase:'build'},key={...scope,taskId:'T'}
  const source={...scope,revision:1,policyRevision:2,upstreamDigests:[],nodes:[{key,goal:'g',rev:1,dependsOn:[]}]}
  const parsed=value=>({ok:true,value})
  const m=stageProjection(source,{parseGraph:parsed,digest:'digest',reviewed:false,gaps:[],
    status:new Map([['T',{ready:true,reviewed:true,state:'READY',gaps:[]}]])})
  assert.equal(m.status.get('T').eligible,false)
  const options={parseGraph:parsed,digest:'digest',statusDigest:'digest',statusRef:m.graph.ref,reviewed:true,gaps:[],
    status:new Map([['T',{ready:true,reviewed:true,state:'READY',observe:false,gaps:[]}]])}
  assert.equal(stageProjection(source,options).status.get('T').eligible,true)
  assert.equal(stageProjection({...source,revision:2},options).status.get('T').eligible,false)
  for(const op of ['addTask','splitTask','remove','setDependencies','reorder','reviseGoal','reviewInputs']){
    assert.equal(stagePatch(m.graph.ref,{op,key},parsed).payload.op,op)
  }
  assert.throws(()=>stagePatch(m.graph.ref,{op:'exec',key},parsed))
  assert.throws(()=>stagePatch(m.graph.ref,{op:'remove',key:{...key,phase:'other'}},parsed))
  assert.throws(()=>stagePatch(m.graph.ref,{op:'remove',key},()=>({ok:false})))
})
test('template port uses explicit cell mapping, no expanded write and no stale draft',()=>{
  const args={source:ref,baseIds:new Set(['training']),templateDigest:'t',validation:{valid:true,template_digest:'t',dag_digest:'d',
    dag:{nodes:['cell1','cell2'].map(id=>({id,base_id:'training',depends_on:[]}))}}}
  const m=expandedProjection(args)
  assert.equal(m.locators.size,2)
  assert.equal(m.locators.get('cell2').baseId,'training')
  assert.throws(()=>expandedProjection({...args,templateDigest:'other'}))
  const current={ref,epoch:4,revision:2,templateDigest:'t'}
  const proposal={matrix:{rank:[4,8]},join:'all_success',retry:2}
  const req={...current,projection:'source'}
  assert.deepEqual(templateEdit(current,req,proposal),{expected_revision:2,proposal})
  assert.throws(()=>templateEdit(current,{...req,epoch:3},proposal))
  assert.throws(()=>templateEdit(current,{...req,projection:'expanded'},proposal))
})

test('draft request IDs cannot be reused or clear later edits',()=>{
  const slot=draftJournal().slot('user',{ref,nodeId:'A',projection:'source'},'chat')
  slot.edit('one');slot.begin('q');slot.settle('q','applied');slot.edit('two')
  assert.throws(()=>slot.begin('q'),/REQUEST/)
  assert.equal(slot.settle('q','applied'),false)
  assert.equal(slot.read().value,'two')
})
test('matrix validator refuses invalid or unmapped compiled cells',()=>{
  const args={source:ref,templateDigest:'t',baseIds:new Set(['base']),validation:{valid:true,
    template_digest:'t',dag_digest:'d',dag:{nodes:[{id:'cell',base_id:'other',depends_on:[]}]}}}
  assert.throws(()=>expandedProjection(args),/MAPPING/)
  args.validation.valid=false
  assert.throws(()=>expandedProjection(args),/STALE_BASE/)
})
