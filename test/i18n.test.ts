import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatMessage,
  getMessages,
  htmlLanguageTag,
  resolveLocale,
} from '../src/i18n';

test('uses Simplified Chinese for Chinese locales and English for everything else', () => {
  assert.equal(resolveLocale('zh-cn'), 'zh-cn');
  assert.equal(resolveLocale('zh-tw'), 'zh-cn');
  assert.equal(resolveLocale('ZH-CN'), 'zh-cn');
  assert.equal(resolveLocale('en'), 'en');
  assert.equal(resolveLocale('en-us'), 'en');
  assert.equal(resolveLocale('fr'), 'en');
  assert.equal(resolveLocale(undefined), 'en');
});

test('maps UI locales to valid HTML language tags', () => {
  assert.equal(htmlLanguageTag('en'), 'en');
  assert.equal(htmlLanguageTag('zh-cn'), 'zh-CN');
});

test('English and Chinese dictionaries have identical keys, non-empty text, and matching placeholders', () => {
  const en = flatten(getMessages('en'));
  const zh = flatten(getMessages('zh-cn'));

  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [key, english] of Object.entries(en)) {
    const chinese = zh[key];
    assert.ok(english.trim().length > 0, `${key} must not be empty in English`);
    assert.ok(chinese && chinese.trim().length > 0, `${key} must not be empty in Chinese`);
    assert.deepEqual(
      placeholders(english),
      placeholders(chinese),
      `placeholders differ for ${key}`,
    );
  }
  assert.notEqual(getMessages('en').heading, getMessages('zh-cn').heading);
});

test('formatMessage replaces only the provided placeholders', () => {
  assert.equal(
    formatMessage('Could not save: {error}', { error: 'disk {full}' }),
    'Could not save: disk {full}',
  );
  assert.equal(formatMessage('保存失败：{error}', { error: '拒绝访问' }), '保存失败：拒绝访问');
  assert.equal(formatMessage('Keep {missing}', {}), 'Keep {missing}');
});

function flatten(value: object, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') {
      result[path] = child;
    } else if (child && typeof child === 'object') {
      Object.assign(result, flatten(child as object, path));
    }
  }
  return result;
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();
}
