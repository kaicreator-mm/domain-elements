import {recordDigest,verifyCatalog} from '../packages/cli/binding.mjs'
import {CONTRACTS} from '../packages/cli/contracts.mjs'

function port(id,schema,completeness='full'){
  return {namespace:'de',id,revision:1,schemaDigest:recordDigest(schema),cardinality:'one',completeness}
}
export function multilingual({descriptors}){
  const local=id=>'domain-elements/'+id+'/1/r7'
  const capabilities=descriptors.map(d=>{
    const legacy=p=>port(p.id,CONTRACTS[p.id])
    return {owner:'domain-elements',id:d.id,contractVersion:d.contractVersion,profile:'r7',
      role:d.role,use:d.use==='json-sync'?'local':'discovery',aliases:d.aliases,
      inputs:d.inputs.map(legacy),outputs:d.outputs.map(legacy),
      implementations:[{id:'js.'+d.id,version:d.packageVersion,language:'js',
        runtime:d.runtime[0],package:d.package,symbol:d.symbol,sdk:'none',effects:d.effects,
        requires:d.requires.map(e=>({name:e.id,target:local(e.id),port:null,optional:e.optional}))}]}
  })
  const query={source:'safe-integer[0..5]',predicate:['all','even'],limits:{maxVisited:[0,6],maxReturned:[0,6]}}
  const result={items:'safe-integer[]',visited:'count',complete:'boolean',truncated:'boolean',
    truncationReason:['VISIT_LIMIT','RESULT_LIMIT','absent']}
  capabilities.push({owner:'domain-harness',id:'bounded-query.select',contractVersion:'1',
    profile:'integer-query@1',role:'function',use:'fixture',aliases:[],
    inputs:[port('integer-query',query)],outputs:[port('bounded-result',result,'bounded')],
    implementations:[['js','node','@kaicreator/domain-harness','0.11.11'],['python','cpython','domain-harness','0.1.0']]
      .map(([language,runtime,pkg,version])=>({id:'dh.'+language+'.query',version,language,runtime,
        package:pkg,symbol:'BoundedQueryElement.select',sdk:version,effects:[],requires:[]}))})
  verifyCatalog(capabilities)
  return {version:2,capabilities}
}
