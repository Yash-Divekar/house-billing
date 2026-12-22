import { describe, expect, test } from 'bun:test';
import { formatInr, formatMonth, formatPhone, normalisePhone, payLink, renderTemplate, upiUri, whatsappLink } from './messages';

describe('renderTemplate', () => {
  test('substitutes known variables', () => {
    expect(renderTemplate('Hi {name}, pay ₹{total}', { name: 'Asha', total: '8,200' })).toBe('Hi Asha, pay ₹8,200');
  });
  test('leaves unknown variables visible', () => {
    expect(renderTemplate('Hi {nmae}', { name: 'Asha' })).toBe('Hi {nmae}');
  });
  test('repeated variables', () => {
    expect(renderTemplate('{a}{a}', { a: 'x' })).toBe('xx');
  });
});

describe('formatting', () => {
  test('Indian grouping', () => {
    expect(formatInr(123456)).toBe('1,23,456');
    expect(formatInr(0)).toBe('0');
    expect(formatInr(-800)).toBe('-800');
  });
  test('month name', () => {
    expect(formatMonth('2026-11')).toBe('November 2026');
  });
});

describe('phone', () => {
  test('adds 91 to 10-digit Indian numbers', () => {
    expect(normalisePhone('98765 43210')).toBe('919876543210');
    expect(normalisePhone('+91 98765-43210')).toBe('919876543210');
    expect(normalisePhone('098765 43210')).toBe('919876543210');
  });
  test('formats for display', () => {
    expect(formatPhone('919876543210')).toBe('+91 98765 43210');
    expect(formatPhone('447700900123')).toBe('+447700900123');
  });
  test('keeps other country codes', () => {
    expect(normalisePhone('+44 7700 900123')).toBe('447700900123');
  });
});

describe('links', () => {
  test('wa.me link encodes text', () => {
    expect(whatsappLink('919876543210', 'Hi ₹1\nBye')).toBe('https://wa.me/919876543210?text=Hi%20%E2%82%B91%0ABye');
  });
  test('pay link carries amount and note, never who gets paid', () => {
    const url = payLink({ base: 'https://h.pages.dev/pay/', amount: 4520, note: 'Flat 2 Nov' });
    expect(url).toBe('https://h.pages.dev/pay/?am=4520&tn=Flat%202%20Nov');
  });
  test('upi uri', () => {
    expect(upiUri({ pa: 'me@upi', pn: 'Yash', am: '4520', tn: 'Flat 2' })).toBe(
      'upi://pay?pa=me%40upi&pn=Yash&am=4520.00&cu=INR&tn=Flat%202',
    );
  });
});
