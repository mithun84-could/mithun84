import test from 'node:test';
import assert from 'node:assert/strict';
import { hasBlockedWord, hasLink, seemsUnderage } from './filter.js';

test('blocks explicit English, Bengali, and Banglish terms, including basic obfuscation', () => {
  assert.equal(hasBlockedWord('That is fucking awful'), true);
  assert.equal(hasBlockedWord('মাদারচোদ'), true);
  assert.equal(hasBlockedWord('m.a.d.a.r.c.h.o.d'), true);
  assert.equal(hasBlockedWord('sh1t'), true);
  assert.equal(hasBlockedWord('fuuuck'), true);
});

test('does not match profanity inside an unrelated word', () => {
  assert.equal(hasBlockedWord('This is a classic conversation'), false);
  assert.equal(hasBlockedWord('Have a wonderful evening'), false);
  assert.equal(hasBlockedWord('The shitake mushrooms are delicious'), false);
});

test('detects URLs and bare domains without blocking ordinary text', () => {
  assert.equal(hasLink('Visit https://example.com/path'), true);
  assert.equal(hasLink('example.com is the website'), true);
  assert.equal(hasLink('Try example.dev or example.co.uk'), true);
  assert.equal(hasLink('email me at hello@example.com'), false);
  assert.equal(hasLink('I had a great conversation today'), false);
});

test('detects self-disclosed underage users in English and Banglish', () => {
  assert.equal(seemsUnderage("I'm 16"), true);
  assert.equal(seemsUnderage('amar boyos 15 bochor'), true);
  assert.equal(seemsUnderage('I am 28'), false);
});
