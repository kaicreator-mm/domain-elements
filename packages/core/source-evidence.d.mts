export declare class SourceEvidenceElement {
  lines(raw:string): {line:number;quote:string}[];
  index(rows:Iterable<{line:number;quote:string}>): (line:number,text:string)=>boolean;
}
