export declare class ExactAnswerElement {
  matches(answer: string, expected: string, caseSensitive: boolean): boolean;
}
export declare class ChoiceSetElement {
  resolve(options: readonly string[], key: number, caseSensitive?: boolean): string;
}
