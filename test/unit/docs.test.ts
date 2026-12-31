import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES } from '../../src/engine/ruleEngine';

const root = path.resolve(__dirname, '../..');
const ruleIds = BUILTIN_RULES.map((r) => r.id).sort();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('package.json'));
const settings = manifest.contributes.configuration.properties;

describe('the built-in rules are listed everywhere they should be', () => {
  it('README table of built-in checks', () => {
    const readme = read('README.md');
    const section = readme.split('## Built-in checks')[1].split('\n## ')[0];
    const listed = [...section.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
    expect(listed.sort()).toEqual(ruleIds);
  });

  it('on/off settings in package.json', () => {
    const toggles = Object.keys(settings)
      .filter((key) => key.startsWith('delphisense.rules.') && settings[key].type === 'boolean')
      .map((key) => key.replace('delphisense.rules.', ''));
    expect(toggles.sort()).toEqual(ruleIds);
  });

  it('`delphisense.rules.disabled` choices in package.json', () => {
    expect([...settings['delphisense.rules.disabled'].items.enum].sort()).toEqual(ruleIds);
  });
});

it('the changelog and the report use the version in package.json', () => {
  expect(read('CHANGELOG.md').match(/^## (\S+)/m)?.[1]).toBe(manifest.version);
  expect(read('src/extension.ts')).toContain(`EXTENSION_VERSION = '${manifest.version}'`);
});
