// One text run, exactly one separator. Never interpret HTML in the reading.
export const rubyPattern = /(?<![\\{])\{\{([^{}|\r\n]+)\|([^{}|\r\n]+)\}\}(?!\})/g;
export function validRuby(match) {
  return Boolean(match[1].trim() && match[2].trim());
}

// Retain old chat history, excluding inline roll commands.
export const legacyRuby = /(?<![\\\[])\[\[(?!\s*\/)([^\[\]|\r\n]+)\|([^\[\]|\r\n]+)\]\](?!\])/g;
export function* rubyMatches(text) {
  const pattern = new RegExp(rubyPattern.source + '|' + legacyRuby.source, 'g');
  for (const match of text.matchAll(pattern)) {
    if (match[1] === undefined) [match[1],match[2]] = [match[3],match[4]];
    if (validRuby(match)) yield match;
  }
}
export function stripRuby(text) {
  let out = '', cursor = 0;
  for (const match of rubyMatches(text)) {
    out += text.slice(cursor, match.index) + match[1];
    cursor = match.index + match[0].length;
  }
  return out + text.slice(cursor);
}
export function rubyAt(text, index) {
  const pattern = new RegExp((text[index] === '{' ? rubyPattern : legacyRuby).source, 'y');
  pattern.lastIndex = index;
  const match = pattern.exec(text);
  return match && validRuby(match) ? match : null;
}
