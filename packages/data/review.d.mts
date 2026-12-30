export declare class PrioritySelectionElement {
  select<T, R extends string>(
    queues: readonly {reason: R; items: readonly T[]; enabled?: boolean}[],
    eligible: (item: T) => boolean
  ): {reason: R; item: T} | undefined;
}
export declare class KnowledgeTracingElement {
  update(prior: number, correct: boolean, params: {slip: number; guess: number; learn: number}): number;
}
export declare class ReviewIntervalElement {
  nextBox(box: number, advance: boolean, ceiling: number): number;
  retention(elapsed: number, stability: number): number;
  days(stability: number, target: number, rounding?: 'ratio-first' | 'legacy'): number;
}
export declare class ReviewStreakElement {
  constructor(accepted: readonly number[], threshold: number);
  historyLimit(current: number): number;
  reached(current: number, newestFirst: Iterable<number>): boolean;
}
