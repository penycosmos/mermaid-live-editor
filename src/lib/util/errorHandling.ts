export function findMostRelevantLineNumber(fragment: string, code: string, reported = 1): number {
  if (!fragment.trim()) return reported;
  const lines = code.split('\n');
  for (const number of [reported, reported - 1, reported + 1]) {
    if (lines[number - 1]?.includes(fragment)) return number;
  }

  let bestLength = 0;
  let bestLine = reported;
  for (const [index, line] of lines.entries()) {
    // 只有超过当前最长匹配的片段，才会改变定位结果。
    for (let start = 0; start + bestLength < fragment.length; start++) {
      while (
        start + bestLength < fragment.length &&
        line.includes(fragment.slice(start, start + bestLength + 1))
      ) {
        bestLength++;
        bestLine = index + 1;
      }
    }
    if (bestLength === fragment.length) break;
  }
  return bestLine;
}

// Function to replace the incorrect line number in the error message
export function replaceLineNumberInErrorMessage(
  errorMessage: string,
  realLineNumber: number
): string {
  const regexParseError = /Parse error on line (\d+):/;
  const regexLexError = /Lexical error on line (\d+)/;
  return errorMessage
    .replace(regexParseError, `Parse error on line ${realLineNumber}:`)
    .replace(regexLexError, `Lexical error on line ${realLineNumber}:`);
}

export function extractErrorLineText(errorMessage: string): string {
  const regex = /Error: Parse error on line \d+:\n(.+)\n+/;
  const match = errorMessage.match(regex);
  if (match) {
    return match[1].replace(/^\.\.\./, '');
  }

  const regexLex = /Error: Lexical error on line \d+. Unrecognized text.\n(.+)\n-+/;
  const matchLex = errorMessage.match(regexLex);
  return matchLex ? matchLex[1].replace(/^\.\.\./, '') : '';
}
