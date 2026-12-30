"""Independent, offline design checks only. No package loading or business dispatch."""
import json,itertools,pathlib
from jsonschema import Draft202012Validator as Validator
root=pathlib.Path(__file__).parent
schema=json.loads((root/'outcome.schema.json').read_text())
Validator.check_schema(schema)
check=Validator(schema)
ok={'code':'C','message':'M'}
cases=[]
for status,value,reason,extra in itertools.product(['COMPLETE','ASK','WAIT','REJECT','FAILED','UNKNOWN','OTHER'],[False,True],[None,ok,{},dict(ok,extra=1),dict(ok,code='')],[False,True]):
 obj={'status':status}
 if value: obj['value']=False
 if reason is not None:obj['reason']=reason
 if extra:obj['dispatch']=True
 expected=not extra and ((status=='COMPLETE' and value and reason is None) or (status not in ['COMPLETE','OTHER'] and not value and reason==ok))
 if check.is_valid(obj)!=expected:raise RuntimeError(obj)
 cases.append({'input':obj,'valid':expected})
print('outcome',len(cases),'accepted',sum(x['valid'] for x in cases))
if json.loads((root/'vectors.json').read_text())!=cases:raise RuntimeError('vectors drift')
