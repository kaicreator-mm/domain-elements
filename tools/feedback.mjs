// Compatibility entry for repository-local callers. The implementation lives in
// the installable CLI package; this wrapper preserves the old repo default path
// and record/stats positional arguments.
import {pathToFileURL,fileURLToPath} from 'node:url'
import {normalizeEntry,record as recordInstalled,stats as statsInstalled,reject} from '../packages/cli/feedback.mjs'

export const DEFAULT_FILE = fileURLToPath(new URL('../.local/feedback.jsonl',import.meta.url))
export {normalizeEntry,reject}
export const record = (entry,{file = DEFAULT_FILE} = {}) => recordInstalled(entry,{file})
export const stats = ({file = DEFAULT_FILE} = {}) => statsInstalled({file})

const [cmd,payload,file] = process.argv.slice(2)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (cmd === 'record') {
      let entry
      try { entry = JSON.parse(payload) } catch { reject('INVALID_JSON') }
      console.log(JSON.stringify({ok:true,result:record(entry,{file})}))
    } else if (cmd === 'stats') {
      console.log(JSON.stringify({ok:true,result:stats({file: payload ?? file})}))
    } else reject('USAGE')
  } catch (error) {
    console.log(JSON.stringify({ok:false,error:{code:error.code ?? 'INTERNAL'}}))
    process.exitCode = error.code && error.code !== 'INTERNAL' ? 2 : 1
  }
}
