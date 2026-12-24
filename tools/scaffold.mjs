// Local draft and derived-candidate generator. It never executes or imports a
// parent, never registers output, and writes only five fixed files into an empty dir.
import {existsSync,readdirSync,statSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import catalog from '../packages/cli/catalog.json' with {type:'json'}
import {CONTRACTS} from '../packages/cli/contracts.mjs'

export function reject(code) { throw Object.assign(new Error(code),{code}) }
const RESERVED = new Set(['break','case','catch','class','const','continue','debugger','default','delete',
  'do','else','enum','export','extends','false','finally','for','function','if','implements','import','in',
  'instanceof','interface','let','new','null','of','package','private','protected','public','return','static',
  'super','switch','this','throw','true','try','typeof','var','void','while','with','yield','await',
  'validate','eval','arguments'])
const ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){2}$/
const symbolFor = id => id.split('.')[2].replace(/-([a-z0-9])/g,(_,char)=>char.toUpperCase())

const VALIDATOR = `
const INPUT_SCHEMA = SCHEMA
const PROTOTYPE_KEYS = new Set(['__proto__','prototype','constructor'])
function matches(schema,value) {
  if (schema.anyOf) return schema.anyOf.some(option=>matches(option,value))
  if (schema.enum) return schema.enum.includes(value)
  if (schema.type==='string') return typeof value==='string'
  if (schema.type==='boolean') return typeof value==='boolean'
  if (schema.type==='integer') return Number.isSafeInteger(value)
  if (schema.type==='array') return Array.isArray(value) && (schema.maxItems===undefined || value.length<=schema.maxItems) &&
    (!schema.items || Array.from(value).every(item=>matches(schema.items,item)))
  if (schema.type==='row') {
    if (!value || typeof value!=='object' || Array.isArray(value)) return false
    const proto=Object.getPrototypeOf(value)
    if (proto!==Object.prototype && proto!==null) return false
    const keys=Object.keys(value)
    return keys.length>=schema.minKeys && keys.length<=schema.maxKeys &&
      keys.every(key=>key.length>0 && !PROTOTYPE_KEYS.has(key) && matches(schema.values,value[key]))
  }
  if (schema.type==='object') {
    if (!value || typeof value!=='object' || Array.isArray(value)) return false
    const proto=Object.getPrototypeOf(value)
    if (proto!==Object.prototype && proto!==null) return false
    const keys=Object.keys(value)
    if (keys.some(key=>PROTOTYPE_KEYS.has(key))) return false
    if (schema.additionalProperties===false && keys.some(key=>!Object.hasOwn(schema.properties,key))) return false
    return (schema.required??[]).every(key=>Object.hasOwn(value,key) && matches(schema.properties[key],value[key]))
  }
  return false
}
function validateDraftInput(input) {
  if (!matches(INPUT_SCHEMA,input)) throw new TypeError('DRAFT_CONTRACT_INPUT')
  return input
}
`

const baseFiles = (id,symbol) => ({
  'element.mjs': `// ${id} core draft. Implement the real logic, keep validate-first.
export function validate(input) {
  if (!Array.isArray(input) || input.length > 50000 ||
      Array.from(input).some(line => typeof line !== 'string')) throw new TypeError('EXPECTED_TEXT_ARRAY')
  return input
}
export function ${symbol}(lines) {
  // TODO: replace the placeholder identity with the real capability.
  return validate(lines)
}
`,
  'elements.draft.json': JSON.stringify([{id,symbol,contract:'text-lines-v1',
    summary:'TODO one-line bilingual summary / TODO 一句话中英摘要',terms:['TODO','关键词','keyword'],
    avoid:'TODO when this element must not be selected / TODO 不应选用的场景',
    example:['b','a','b'],expected:['b','a','b']}],null,2)+'\n',
  'SKILL.md': `# ${id} (draft)\n\nImport {${symbol}} from the local element module. TODO: describe behavior and avoid boundaries. This draft is registered nowhere.\n`,
  'element.test.mjs': `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport {${symbol}} from './element.mjs'\n\ntest('${id} draft sample',()=>assert.deepEqual(${symbol}(['b','a','b']),['b','a','b']))\ntest('${id} rejects invalid input',()=>{for(const bad of [null,42,['a',1]])assert.throws(()=>${symbol}(bad),/EXPECTED_TEXT_ARRAY/)})\n`,
  'CHECKLIST.md': `# 接入清单 · ${id}\n\n1. 实现真实逻辑，保持 EXPECTED_TEXT_ARRAY。\n2. 补全 summary/terms/avoid 与 example/expected；草稿显式 contract: text-lines-v1。\n3. 手动加入 packages/data/elements.json 并在 bindings.mjs 显式登记。\n4. npm run catalog，扩充测试并跑 npm run check。禁止自动注册。\n`
})

function derivedFiles(parent,id,symbol) {
  const inputContract=parent.inputContract??parent.contract
  const outputContract=parent.outputContract??parent.contract
  const manifest={id,symbol,inputContract,outputContract,capabilities:parent.capabilities,
    origin:{kind:'derived',sourceRef:parent.origin.sourceRef,parentId:parent.id,parentVersion:parent.version,
      change:'TODO describe the derived behavior change',evidenceRef:'TODO reference local verification evidence'},
    summary:'TODO derived bilingual summary',terms:parent.terms,avoid:parent.avoid,
    example:parent.example,expected:parent.expected}
  const core=`// Derived from ${parent.id}@${parent.version}; parent code is not imported or modified.
const EXPECTED = ${JSON.stringify(parent.expected,null,2)}
${VALIDATOR.replace('SCHEMA',JSON.stringify(inputContract?CONTRACTS[inputContract].input:null))}
export function ${symbol}(input) {
  validateDraftInput(input)
  // TODO: implement the derived behavior. This placeholder only makes the draft
  // sample executable; candidate static acceptance does not verify this function.
  return structuredClone(EXPECTED)
}
`
  return {
    'element.mjs':core,
    'elements.draft.json':JSON.stringify([manifest],null,2)+'\n',
    'SKILL.md':`# ${id} (derived draft)\n\nParent ${parent.id}@${parent.version}; input ${inputContract}, output ${outputContract}. TODO: document the change, evidence and avoid boundary. No automatic import or registration.\n`,
    'element.test.mjs':`import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport {${symbol}} from './element.mjs'\nimport manifest from './elements.draft.json' with {type:'json'}\n\ntest('${id} executable draft sample',()=>assert.deepEqual(${symbol}(manifest[0].example),manifest[0].expected))\ntest('${id} rejects invalid input',()=>assert.throws(()=>${symbol}(null),/DRAFT_CONTRACT_INPUT/))\n`,
    'CHECKLIST.md':`# 派生接入清单 · ${id}\n\n1. 替换 element.mjs 占位实现，父组件保持不变。\n2. 补齐 manifest 的 summary、origin.change、origin.evidenceRef 和所有 TODO。\n3. 运行 element.test.mjs；再执行 node tools/candidate.mjs <目录> 做纯静态候选检查。\n4. 候选通过不等于函数已验证。只有在隔离副本中显式登记、npm run catalog 和全量回归后才可复用。\n`
  }
}

export function scaffold(elementId,outDir,{from} = {}) {
  if (!ID.test(elementId)) reject('INVALID_ID')
  const symbol=symbolFor(elementId)
  if (RESERVED.has(symbol)) reject('INVALID_ID')
  if (catalog.entries.some(entry=>entry.id===elementId)) reject('ID_EXISTS')
  let files
  if (from) {
    const parent=catalog.entries.find(entry=>entry.id===from)
    if (!parent) reject('UNKNOWN_PARENT')
    files=derivedFiles(parent,elementId,symbol)
  } else {
    if (!/^data\.text\.[a-z]+$/.test(elementId)) reject('INVALID_ID')
    files=baseFiles(elementId,symbol)
  }
  if (!existsSync(outDir)||!statSync(outDir).isDirectory()) reject('DIR_MISSING')
  if (readdirSync(outDir).length) reject('NOT_EMPTY')
  for (const [name,content] of Object.entries(files)) {
    if (existsSync(join(outDir,name))) reject('OVERWRITE')
    writeFileSync(join(outDir,name),content)
  }
  return {dir:resolve(outDir),id:elementId,symbol,files:Object.keys(files).sort(),...(from?{parentId:from}:{})}
}

const args=process.argv.slice(2)
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const derived=args[0]==='--from'
    const [id,dir]=derived?args.slice(2):args
    if (id&&dir&&(!derived||args[1])) console.log(JSON.stringify({ok:true,result:scaffold(id,dir,derived?{from:args[1]}:{})}))
    else reject('USAGE')
  } catch (error) {
    console.log(JSON.stringify({ok:false,error:{code:error.code??'INTERNAL'}}))
    process.exitCode=error.code&&error.code!=='INTERNAL'?2:1
  }
}
