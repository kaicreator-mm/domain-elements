export const ref={host:'demo',scope:'project/v1/phase',graphId:'plan',revision:'7'}
export const node=id=>({id,label:id,ports:['in','out'].map(direction=>({id:direction,direction,typeRef:'artifact',many:false}))})
export function edge(a,b,kind='control'){
  const data=kind==='data'
  return {id:a+'-'+b,kind,from:data?{node:a,port:'out'}:{node:a},to:data?{node:b,port:'in'}:{node:b}}
}
export const graph={schema:'graph.v1',ref,sourceDigest:'source-7',
  nodes:['A','B','C'].map(node),edges:[edge('A','B','data'),edge('B','C')]}
