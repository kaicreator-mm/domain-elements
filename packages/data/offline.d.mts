type Key = readonly (string | number)[]
export declare class RecordIndexElement<T> {
  constructor(rows: readonly T[], key: (row:T) => Key)
  require(parts: Key): T
}
export declare class StagedActivationElement {
  run<S extends {remove():Promise<void>}, T>(commit:()=>Promise<S>,activate:(item:S)=>Promise<T>):Promise<T>
}
export declare class SingleFlightElement<T> {
  run(key:string, work:()=>T|Promise<T>):Promise<T>
}
export declare class PrerequisiteElement {
  met(required:readonly string[], scores:ReadonlyMap<string,number>, threshold:number):boolean
}
