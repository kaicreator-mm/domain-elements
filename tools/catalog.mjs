import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {bindings} from '../packages/cli/bindings.mjs'
import pkg from '../packages/data/package.json' with {type:'json'}
import cli from '../packages/cli/package.json' with {type:'json'}
import elements from '../packages/data/elements.json' with {type:'json'}
import {validateManifest,CONTRACTS,manifestContracts} from './validate.mjs'

assert.equal(cli.dependencies[pkg.name], pkg.version)
const entries = validateManifest(elements, bindings).map(item => {
  const {inputContract,outputContract} = manifestContracts(item)
  return {...item, package:pkg.name, version:pkg.version, inputContract, outputContract,
    input:CONTRACTS[inputContract].input, output:CONTRACTS[outputContract].output,
    runtime:'node>=24', effects:[], maturity:'experimental', skill:pkg.name+'/SKILL.md'}
}).sort((a,b)=>a.id<b.id?-1:1)
const path = new URL('../packages/cli/catalog.json',import.meta.url)
const bytes = JSON.stringify({schema:1,entries},null,2)+'\n'
if (process.argv.includes('--check')) assert.equal(readFileSync(path,'utf8'),bytes,'stale catalog: npm run catalog')
else writeFileSync(path,bytes)
