import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BD_PHONE_ERROR_BN,
  BD_PHONE_ERROR_EN,
  getBdPhoneDedupeKey,
  getBdPhoneErrorMessage,
  isValidBdPhone,
  normalizeBdPhone,
  normalizeBdPhoneDigits,
  phonesMatchForTracking,
  toAsciiDigits,
} from './phone';

test('Phone helper: converts Bengali numerals to ASCII digits', () => {
  assert.equal(toAsciiDigits('০১৭১১-০০০১১১'), '01711-000111');
  assert.equal(toAsciiDigits('+৮৮০১৯১২৩৪৫৬৭৮'), '+8801912345678');
  assert.equal(toAsciiDigits('abc0123'), 'abc0123');
});

test('Phone helper: accepts 11-digit, 13-digit, and +8801 formats and normalizes to 01XXXXXXXXX', () => {
  assert.equal(normalizeBdPhone('01711000111'), '01711000111');
  assert.equal(normalizeBdPhone('018-1234-5678'), '01812345678');
  assert.equal(normalizeBdPhone('8801912345678'), '01912345678');
  assert.equal(normalizeBdPhone('+8801612345678'), '01612345678');
  assert.equal(normalizeBdPhone('+88 015 1234 5678'), '01512345678');
  assert.equal(normalizeBdPhone('০১৭১১০০০১১১'), '01711000111');
  assert.equal(normalizeBdPhone('৮৮০১৭১১০০০১১১'), '01711000111');
  assert.equal(normalizeBdPhone('+৮৮০১৩১২৩৪৫৬৭৮'), '01312345678');
  assert.equal(normalizeBdPhone('+88 (014) 1234-5678'), '01412345678');
});

test('Phone helper: rejects invalid Bangladesh mobile numbers', () => {
  assert.equal(normalizeBdPhone(''), null);
  assert.equal(normalizeBdPhone('01212345678'), null); // invalid prefix 012
  assert.equal(normalizeBdPhone('0171100011'), null); // 10 digits
  assert.equal(normalizeBdPhone('017110001111'), null); // 12 digits
  assert.equal(normalizeBdPhone('880171100011'), null); // 12 digits
  assert.equal(normalizeBdPhone('+88017110001112'), null); // 14 digits
  assert.equal(normalizeBdPhone('phone-number'), null);
  assert.equal(isValidBdPhone('01711000111'), true);
  assert.equal(isValidBdPhone('01111000111'), false);
});

test('Phone helper: deduplication and tracking match work across all accepted formats', () => {
  assert.equal(getBdPhoneDedupeKey('01711000111'), '01711000111');
  assert.equal(getBdPhoneDedupeKey('8801711000111'), '01711000111');
  assert.equal(getBdPhoneDedupeKey('+8801711000111'), '01711000111');
  assert.equal(getBdPhoneDedupeKey('০১৭১১-০০০১১১'), '01711000111');
  assert.equal(normalizeBdPhoneDigits('০১৭১১ ০০০১১১'), '01711000111');

  assert.equal(phonesMatchForTracking('+8801711000111', '01711000111'), true);
  assert.equal(phonesMatchForTracking('৮৮০১৭১১০০০১১১', '01711-000111'), true);
  assert.equal(phonesMatchForTracking('01811000222', '01711000111'), false);
});

test('Phone helper: validation error copy mentions all three accepted formats', () => {
  assert.ok(BD_PHONE_ERROR_EN.includes('01XXXXXXXXX'));
  assert.ok(BD_PHONE_ERROR_EN.includes('8801XXXXXXXXX'));
  assert.ok(BD_PHONE_ERROR_EN.includes('+8801XXXXXXXXX'));
  assert.ok(BD_PHONE_ERROR_BN.includes('01XXXXXXXXX'));
  assert.ok(BD_PHONE_ERROR_BN.includes('8801XXXXXXXXX'));
  assert.ok(BD_PHONE_ERROR_BN.includes('+8801XXXXXXXXX'));
  assert.equal(getBdPhoneErrorMessage('en'), BD_PHONE_ERROR_EN);
  assert.equal(getBdPhoneErrorMessage('bn'), BD_PHONE_ERROR_BN);
});
