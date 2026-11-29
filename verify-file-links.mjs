import assert from 'node:assert/strict';
import {plainFileLinks} from './format.mjs';
// Forms seen in agy transcripts: [name](file:///abs), optional #L1 or #L1-L9 anchor.
const cwd='/repo';
const cases=[
 ['See [a.md](file:///repo/docs/a.md).','See `docs/a.md`.'],
 ['[a.md](file:///repo/docs/a.md#L51-L68)','`docs/a.md:51-68`'],
 ['[docs/a.md](file:///repo/docs/a.md#L4)','`docs/a.md:4`'],
 ['[n.md](file:///elsewhere/n.md)','`/elsewhere/n.md`'],
 ['[x.mjs](file:///tmp/a%20b/x.mjs)','`/tmp/a b/x.mjs`'],
 ['[the notes](file:///elsewhere/n.md)','the notes (`/elsewhere/n.md`)'],
 ['[`a.md`](file:///repo/a.md)','`a.md`'],
 ['[web](https://example.com) and `[a](file:///x)`','[web](https://example.com) and `[a](file:///x)`'],
 ['```\n[a.md](file:///repo/a.md)\n```\n[a.md](file:///repo/a.md)','```\n[a.md](file:///repo/a.md)\n```\n`a.md`'],
 ['/repo2 is not inside: [b](file:///repo2/b)','/repo2 is not inside: `/repo2/b`'],
];
for(const [input,want] of cases)assert.equal(plainFileLinks(input,{cwd}),want,input);
assert.equal(plainFileLinks('[a.md](file:///repo/a.md)'),'`/repo/a.md`','no cwd: absolute path');
assert.equal(plainFileLinks('no links here',{cwd}),'no links here');
console.log('PASS: file:// Markdown links become inline-code locations (cwd-relative, line anchors), https links and code stay verbatim.');
