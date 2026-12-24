// Single serializable contract registry shared by build tools, CLI and tests.
// The interpreter deliberately supports only the declared array/object/scalar,
// enum, anyOf and bounded row-mapping constructs; it is not a general evaluator.
const PAIR = {type:'object',properties:{source:{type:'string'},target:{type:'string'}},
  required:['source','target'],additionalProperties:false}
const SCALAR = {anyOf:[{type:'string'},{type:'boolean'},{type:'integer'}]}
const ROW = {type:'row',minKeys:1,maxKeys:16,values:SCALAR}
const OBSERVATION = {type:'object',properties:{row:ROW,expected:{type:'boolean'},
  observed:{anyOf:[{type:'boolean'},{enum:['NON_BOOLEAN']}]}},
  required:['row','expected','observed'],additionalProperties:false}
const DECISION = {type:'object',properties:{row:ROW,accept:{type:'boolean'}},
  required:['row','accept'],additionalProperties:false}
const BOUNDARY = {type:'object',properties:{field:{type:'string'},left:DECISION,right:DECISION},
  required:['field','left','right'],additionalProperties:false}
const arrayOf = (items,maxItems) => ({type:'array',items,maxItems})
const both = schema => ({input:schema,output:schema})

const string={type:'string'},bool={type:'boolean'},integer={type:'integer'}
const record=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const strings=arrayOf(string,128)
const fields={type:'row',minKeys:0,maxKeys:128,values:string}
const row={type:'row',minKeys:1,maxKeys:64,values:SCALAR}
const messages=arrayOf(record({id:string,role:{enum:['user','assistant','system']},text:string}),5000)
const tasks=arrayOf(record({id:string,label:string,dependsOn:strings,status:{enum:['pending','running','done','failed']}}),1000)
const profiles=arrayOf(record({id:string,enabled:bool,approved:bool,available:bool,tools:bool,limit:integer}),128)
const turns=arrayOf(record({user:string,assistant:string,cost:integer}),2048)
export const CONTRACTS = {
  'chat-query-v1':both(record({messages,query:string})),
  'chat-view-v1':both(record({visible:messages,total:integer})),
  'task-graph-v1':both(tasks),
  'dag-view-v1':both(record({layers:arrayOf(arrayOf(string,1000),1000),ready:arrayOf(string,1000),blocked:arrayOf(string,1000)})),
  'list-query-v1':both(record({rows:arrayOf(row,50000),columns:strings,query:string,sort:string,descending:bool,page:integer,size:integer})),
  'list-view-v1':both(record({visible:arrayOf(row,200),page:integer,pages:integer,total:integer})),
  'draft-v1':both(record({text:string,form:fields,fields:strings,revision:integer})),
  'draft-sync-v1':both(record({text:string,form:fields,pruned:strings,revision:integer})),
  'flat-row-v1':both(row),
  'string-v1':both(string),
  'policy-v1':both(record({mode:{enum:['pin','inherit','off']},pin:string,profiles,inputTokens:integer,tools:bool})),
  'selection-v1':both(record({id:string,reason:string})),
  'reply-v1':both(record({raw:string,fields:strings})),
  'string-fields-v1':both(fields),
  'history-budget-v1':both(record({turns,budget:integer,reserved:integer})),
  'recent-turns-v1':both(record({turns,used:integer,dropped:integer})),
  'text-lines-v1': both(arrayOf({type:'string'},50000)),
  'parallel-pairs-v1': both(arrayOf(PAIR,50000)),
  'observations-v1': both(arrayOf(OBSERVATION,4096)),
  'decisions-v1': both(arrayOf(DECISION,4096)),
  'boundary-pairs-v1': both(arrayOf(BOUNDARY,4096))
}
const INPUT_ERRORS = {
  'text-lines-v1':'EXPECTED_TEXT_ARRAY',
  'parallel-pairs-v1':'EXPECTED_PAIRS_ARRAY',
  'observations-v1':'EXPECTED_OBSERVATIONS_ARRAY',
  'decisions-v1':'EXPECTED_DECISIONS_ARRAY',
  'boundary-pairs-v1':'EXPECTED_BOUNDARY_PAIRS_ARRAY'
}
const PROTOTYPE_KEYS = new Set(['__proto__','prototype','constructor'])

export function reject(code) { throw Object.assign(new Error(code),{code}) }

export function matchesSchema(schema,value) {
  if (schema.anyOf) return schema.anyOf.some(option => matchesSchema(option,value))
  if (schema.enum) return schema.enum.includes(value)
  if (schema.type === 'string') return typeof value === 'string'
  if (schema.type === 'boolean') return typeof value === 'boolean'
  if (schema.type === 'integer') return Number.isSafeInteger(value)
  if (schema.type === 'array')
    return Array.isArray(value) && (schema.maxItems === undefined || value.length <= schema.maxItems) &&
      (!schema.items || Array.from(value).every(item => matchesSchema(schema.items,item)))
  if (schema.type === 'row') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return false
    const keys = Object.keys(value)
    return keys.length >= schema.minKeys && keys.length <= schema.maxKeys &&
      keys.every(key => key.length > 0 && !PROTOTYPE_KEYS.has(key) && matchesSchema(schema.values,value[key]))
  }
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return false
    const keys = Object.keys(value)
    if (keys.some(key => PROTOTYPE_KEYS.has(key))) return false
    if (schema.additionalProperties === false && keys.some(key => !Object.hasOwn(schema.properties,key))) return false
    return (schema.required ?? []).every(key => Object.hasOwn(value,key) && matchesSchema(schema.properties[key],value[key]))
  }
  return false
}

export function assertContract(name,value,direction = 'input') {
  const contract = CONTRACTS[name]
  if (!contract || (direction !== 'input' && direction !== 'output')) reject('UNKNOWN_CONTRACT')
  if (!matchesSchema(contract[direction],value))
    reject(direction === 'output' ? 'OUTPUT_CONTRACT' : (INPUT_ERRORS[name] ?? 'CONTRACT_INPUT'))
  return value
}
