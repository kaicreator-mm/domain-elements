// Compare trusted, isolated host functions. No production imports or network access.
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {revisionPlan} from './host-shadow.mjs'
const {targetSavePlan}=await import(pathToFileURL(process.argv[2]))
let checked=0
for(const tab of ['template','method','preset','eval'])
  for(const storeRevision of [0,2,3])
    for(const baseProtocolId of [null,'e'])
      for(const baseRef of [null,{id:'x',revision:2,digest:'d'}])
        for(const id of ['x','y']){
          const proposal={template_id:id,preset_id:id,method_id:id,parent:{id:'x'},revision:7}
          const input={tab,storeRevision,baseProtocolId,baseRef,proposal,lastSaved:null}
          const {unchangedSinceSave,...expected}=targetSavePlan(structuredClone(input))
          assert.deepEqual(revisionPlan(input),expected)
          checked++
        }
console.log('Revision fields matched',checked)
