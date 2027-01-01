const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  parseUsers,
  templateCheckboxes,
  tickedCheckboxes,
} = require('../index.js');

test('ticked checkboxes are counted in any list style', () => {
  const body = [
    '- [x] a',
    '* [X] b',
    '1. [x] c',
    '  > - [x] d',
    '- [ ] e',
    '- [x]',
    'text - [x] f',
    '[x] g',
  ];
  assert.equal(tickedCheckboxes(body.join('\r\n')), 4);
  assert.equal(tickedCheckboxes(null), 0);
});

test('ticked checkboxes after an unclosed comment count', () => {
  assert.equal(tickedCheckboxes('Parsing `<!--` fails.\n- [x] a'), 1);
});

test('counting is linear on long input', () => {
  for (const unit of [
    '\n',
    ' ',
    '> ',
    '- ',
    '- [',
    '- [x] ',
    '- [x]\n',
    '1',
    '<!--',
  ]) {
    const start = performance.now();
    tickedCheckboxes(unit.repeat(200000));
    templateCheckboxes('a.md', unit.repeat(200000));
    assert.ok(performance.now() - start < 2000, unit);
  }
});

test('Markdown templates skip checkboxes in comments', () => {
  assert.deepEqual(
    templateCheckboxes(
      'pull_request_template.md',
      '<!-- Tick them:\n- [x] like this\n-->\n- [ ] One.\n- [x] Two.\n<!-- - [ ] no',
    ),
    ['One.', 'Two.'],
  );
});

test('issue forms count the checkboxes that they require', () => {
  const form = `name: Bug report
description: body
body:
  - type: markdown
    attributes:
      value: |
        - type: checkboxes
          options:
            - label: Not a checkbox
              required: true
  - type: checkboxes # comment
    id: terms
    attributes:
      label: Before you start
      options:
        # comment
        - label: I have read the [guide](https://example.com/#a).
          required: true
        - label: >-
            It affects
            a project of mine.
          required: true # comment
        - required: true
          label: "Quoted: \\"a\\" #1"
        - label: I want to send a pull request.
        - label: Optional.
          required: false
    validations:
      required: true
  - type: dropdown
    attributes:
      label: Version
      options:
        - One
    validations:
      required: true
`;
  const expected = [
    'I have read the [guide](https://example.com/#a).',
    'It affects a project of mine.',
    'Quoted: "a" #1',
  ];
  assert.deepEqual(templateCheckboxes('bug.yml', form), expected);
  assert.deepEqual(
    templateCheckboxes('bug.yaml', form.replaceAll('\n', '\r\n')),
    expected,
  );
});

test('issue forms may leave lists unindented', () => {
  assert.deepEqual(
    templateCheckboxes(
      'bug.yml',
      `body:
- attributes:
    options:
    - label: 'It''s mine'
      required: true
  type: 'checkboxes'
- type: input
  validations:
    required: true
labels:
- type: checkboxes
`,
    ),
    ["It's mine"],
  );
});

test('trusted users files have a username per line', () => {
  assert.deepEqual(parseUsers('# Team\r\na-b\r\n\r\n  C_d # note\n'), [
    'a-b',
    'C_d',
  ]);
  assert.throws(() => parseUsers('a\nusers = ["b"]\n'), /Entry 2/);
});
