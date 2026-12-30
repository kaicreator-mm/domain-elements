export interface PageState {readonly scope:string; readonly page:number; readonly size:number}
export declare class TablePageElement {
  change(scope:string,displayPage:number,size:number): PageState;
  current(state:PageState|null|undefined,scope:string,size:number): number;
  rows<R extends readonly unknown[]>(rows:R,key:(row:R[number])=>string|number): R;
}
