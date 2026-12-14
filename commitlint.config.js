const explicitAiCoauthor = /Co-authored-by:.*(Copilot|Cursor|Claude|ChatGPT)/i;
const genericCoauthor = /^\s*Co-authored-by:\s*.+$/im;

function noCoAuthorTrailer(parsed) {
  const text = [parsed.raw, parsed.header, parsed.body, parsed.footer].filter(Boolean).join('\n');
  const found = explicitAiCoauthor.test(text) || genericCoauthor.test(text);
  return [
    !found,
    'Co-authored-by trailers are not allowed (Copilot, Cursor, Claude, ChatGPT, or any other identity)',
  ];
}

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [{ rules: { 'no-co-author-trailer': noCoAuthorTrailer } }],
  rules: {
    'no-co-author-trailer': [2, 'always'],
  },
};
