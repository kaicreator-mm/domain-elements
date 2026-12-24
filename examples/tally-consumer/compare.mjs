import {selectCounterexamples} from '@kaicreator/de-engineering'
import {CounterexampleElement} from './original-counterexample.mjs'

// Non-sensitive development sample from tests/v220/nodes/I01/r7.test.mjs at the
// pinned Tally commit, plus synthetic duplicate/category boundary vectors.
const development=[
  {row:{n:3},expected:true,observed:false},
  {row:{n:8},expected:false,observed:true},
  {row:{n:4},expected:true,observed:false},
  {row:{n:0},expected:false,observed:'NON_BOOLEAN'}
]
const duplicates=[
  {row:{n:3,active:true},expected:true,observed:false},
  {row:{active:true,n:3},expected:true,observed:false},
  {row:{n:8,active:true},expected:true,observed:false},
  {row:{n:4},expected:false,observed:true},
  {row:{n:0},expected:false,observed:false}
]
const categories=[
  {row:{id:'A'},expected:true,observed:false},
  {row:{id:'B'},expected:false,observed:true},
  {row:{id:'C'},expected:true,observed:'NON_BOOLEAN'},
  {row:{id:'D'},expected:false,observed:'NON_BOOLEAN'}
]
const original=new CounterexampleElement()
const result={}
for(const [name,rows] of Object.entries({development,duplicates,categories}))
  result[name]={original:original.select(rows),packaged:selectCounterexamples(rows)}
process.stdout.write(JSON.stringify(result))
