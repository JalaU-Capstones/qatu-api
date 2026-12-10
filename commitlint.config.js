const aiCoauthors = [
  'Co-authored-by: Copilot',
  'Co-authored-by: Cursor',
  'Co-authored-by: Claude',
  'Co-authored-by: ChatGPT',
];

function noAiCoAuthor(parsed) {
  const text = [parsed.raw, parsed.header, parsed.body, parsed.footer].filter(Boolean).join('\n');
  const found = aiCoauthors.some((pattern) => text.includes(pattern));
  return [!found, 'AI co-author trailers are not allowed'];
}

export default {
  extends: ['@commitlint/config-conventional'],
  plugins: [{ rules: { 'no-ai-co-author': noAiCoAuthor } }],
  rules: {
    'no-ai-co-author': [2, 'always'],
  },
};
