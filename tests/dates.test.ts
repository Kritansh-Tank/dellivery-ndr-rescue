import { describe, it, expect } from 'vitest';
import {
  extractAddressDraft,
  getIstDateInfo,
  parseDayOffsetFromText,
  parseSlotFromText,
  validateIstReattemptDate,
} from '../src/worker/agent/dates';

describe('IST date & multilingual slot parsing', () => {
  // 2026-12-23 is Wednesday (IST); 2026-12-27 is Sunday (IST)
  const wednesdayMs = Date.parse('2026-12-23T06:00:00.000Z');

  it('computes today..+3 days in IST and rejects Sundays', () => {
    const friMs = Date.parse('2026-12-25T06:00:00.000Z'); // Fri Dec 25, Sun is Dec 27 (+2)
    const sunday = getIstDateInfo(friMs, 2);
    expect(sunday.isSunday).toBe(true);
    expect(sunday.dateStr).toBe('2026-12-27');

    const check = validateIstReattemptDate('2026-12-27', friMs);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe('sunday');
    expect(check.suggestedDate?.dateStr).toBe('2026-12-28');
  });

  it('rejects dates more than 3 days out', () => {
    const check = validateIstReattemptDate('2026-12-30', wednesdayMs);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe('out_of_range');
  });

  it('parses relative day offsets & slots in EN, Hinglish, HI, TA', () => {
    expect(parseDayOffsetFromText('parso subah')).toBe(2);
    expect(parseSlotFromText('parso subah')).toBe('morning');
    expect(parseDayOffsetFromText('परसों शाम में आ जाइए')).toBe(2);
    expect(parseSlotFromText('परसों शाम में आ जाइए')).toBe('evening');
    expect(parseDayOffsetFromText('நாளை மதியம்')).toBe(1);
    expect(parseSlotFromText('நாளை மதியம்')).toBe('afternoon');
    expect(parseSlotFromText('drop it off around 7pm')).toBe('evening');
    expect(parseSlotFromText('come at 2:30 pm')).toBe('afternoon');
    expect(parseSlotFromText('available after 10am')).toBe('morning');
  });

  it('extracts house line1, landmark, and bad 5-digit pincodes across languages', () => {
    const d1 = extractAddressDraft(
      'Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102'
    );
    expect(d1.line1).toBe('Flat 302, Shanti Apartments, Sector 21');
    expect(d1.landmark).toBe('SBI ATM');
    expect(d1.pincode).toBe('41102');

    const d2 = extractAddressDraft(
      'முகவரி தவறு. Plot 9, Lane 4, Shivaji Colony, Government school அருகில், பின்கோடு 64101'
    );
    expect(d2.line1).toBe('Plot 9, Lane 4, Shivaji Colony');
    expect(d2.landmark).toBe('Government school');
    expect(d2.pincode).toBe('64101');
  });
});

