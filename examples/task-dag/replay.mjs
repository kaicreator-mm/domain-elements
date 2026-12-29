// Offline acceptance tool. Run only with trusted local host source and a compiled test fixture.
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {stageProjection,stagePatch,expandedProjection} from './ports.mjs'

const [, ,contractFile,fixture]=process.argv
const {parseGraph,parsePatch}=await import(pathToFileURL(resolve(contractFile)))
const scope={projectId:'p',versionId:'v',phase:'implementation'}
const key={...scope,taskId:'A'}
const stage={...scope,revision:1,policyRevision:1,upstreamDigests:[],
  nodes:[{key,rev:1,goal:'step',dependsOn:[],inputs:[],criteria:[],expected:[],
    executor:{mode:'human',adapterId:'person',writeSet:[],capabilities:[]}}]}
const {graph}=stageProjection(stage,{parseGraph,digest:'sample',status:new Map(),reviewed:false,gaps:[]})
const patches=[
  {op:'addTask',key:{...key,taskId:'B'},goal:'second',dependsOn:[key]},
  {op:'remove',key},{op:'reorder',key,before:null},{op:'setDependencies',key,dependsOn:[]},
  {op:'reviseGoal',key,goal:'revised'},{op:'splitTask',key,children:[{taskId:'A1',goal:'part'}]},
  {op:'reviewInputs',key,reason:'change',inputs:[{kind:'file',refId:'f',label:'file',digest:'a'.repeat(64),mediaType:'text/plain',origin:'repo'}]}
]
for(const patch of patches)assert.deepEqual(stagePatch(graph.ref,patch,parsePatch).payload,patch)
assert.throws(()=>stagePatch(graph.ref,{...patches[1],unknown:true},parsePatch))
assert.throws(()=>stagePatch(graph.ref,{...patches[1],key:{...key,versionId:'other'}},parsePatch))
const validation=JSON.parse(readFileSync(fixture,'utf8'))
assert.equal(validation.valid,true)
assert.equal(validation.training_authorized,false)
const source={host:'templates',scope:'fixture',graphId:'template',revision:'1'}
const baseIds=new Set(['train','score','summary'])
const input={source,baseIds,templateDigest:validation.template_digest,validation}
assert.throws(()=>expandedProjection({...input,baseIds:new Set(['other'])}),/MAPPING/)
assert.throws(()=>expandedProjection({...input,validation:{...validation,valid:false}}))
const expanded=expandedProjection(input)
assert.equal(expanded.locators.size,validation.dag.nodes.length)
assert.ok(expanded.locators.size>baseIds.size)
assert.throws(()=>expandedProjection({...input,templateDigest:'obsolete'}))
console.log(JSON.stringify({patches:patches.length,cells:expanded.locators.size,bases:baseIds.size,edges:expanded.graph.edges.length}))
