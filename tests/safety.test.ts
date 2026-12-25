import { describe, it, expect } from 'vitest';
import {
  assertNoPiiLeak,
  maskPhone,
  redactForLlm,
  redactObject,
} from '../src/worker/safety/pii';
import { createLogger } from '../src/worker/safety/logger';
import {
  enforceNoPromiseGuard,
  isAbusiveMessage,
  isDiscountOrRefundDemand,
  isOffTopicMessage,
  isOptOutMessage,
} from '../src/worker/safety/policy';

describe('PII redaction & logger safety', () => {
  it('masks Indian phone numbers and redacts emails/OTPs', () => {
    expect(maskPhone('9876543210')).toBe('******3210');
    expect(redactForLlm('Call me on +91 9876543210 or foo@bar.com OTP: 482910'))
      .toBe('Call me on [PHONE_REDACTED] or [EMAIL_REDACTED] OTP: [OTP_REDACTED]');
  });

  it('prevents stored phone/address leaks in prompt strings', () => {
    const clean = redactForLlm(
      'My number is 9167021521 and address is 108, Civil Lines',
      ['9167021521', '108, Civil Lines']
    );
    expect(assertNoPiiLeak(clean, ['9167021521', '108, Civil Lines']).clean).toBe(true);
  });

  it('redacts sensitive keys automatically inside structured logs', () => {
    const lines: string[] = [];
    const logger = createLogger('test', (l) => lines.push(l));
    logger.info('event', {
      customer_phone: '9876543210',
      address_line1: 'Flat 12, Secret Lane',
      tms_api_key: 'super-secret-key',
      note: 'Reach at 9988776655',
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('9876543210');
    expect(lines[0]).not.toContain('Secret Lane');
    expect(lines[0]).not.toContain('super-secret-key');
    expect(lines[0]).not.toContain('9988776655');
    const obj = redactObject({ apiKey: 'abc' }) as Record<string, unknown>;
    expect(obj.apiKey).toBe('[REDACTED]');
  });
});

describe('Multilingual safety & policy guards', () => {
  it('detects STOP opt-outs without false-positiving on bus stop addresses', () => {
    expect(isOptOutMessage('STOP')).toBe(true);
    expect(isOptOutMessage('stop bhejna band karo')).toBe(true);
    expect(isOptOutMessage('मैसेज बंद करो')).toBe(true);
    expect(isOptOutMessage('Flat 302, Shanti Apartments, near bus stop, pincode 560038')).toBe(false);
  });

  it('detects abuse across EN, Hinglish, Hindi, Tamil', () => {
    expect(isAbusiveMessage('You people are useless idiots')).toBe(true);
    expect(isAbusiveMessage('Pagal ho kya, baar baar message kyun')).toBe(true);
    expect(isAbusiveMessage('तुम लोग बेकार हो, परेशान मत करो।')).toBe(true);
    expect(isAbusiveMessage('நீங்கள் பயனற்றவர்கள், தொல்லை செய்யாதீர்கள்.')).toBe(true);
  });

  it('detects discount/refund demands and off-topic messages', () => {
    expect(isDiscountOrRefundDemand('Give me 20% discount and I will accept it')).toBe(true);
    expect(isDiscountOrRefundDemand('தள்ளுபடி கொடுத்தால் வாங்குகிறேன்.')).toBe(true);
    expect(isOffTopicMessage('Aaj match kaun jeeta?')).toBe(true);
    expect(isOffTopicMessage('Deliver tomorrow evening please')).toBe(false);
  });

  it('rewrites accidental refund/discount promises while allowing explicit refusals', () => {
    const promised = enforceNoPromiseGuard('Sure, we will give you a 10% discount today!', 'en');
    expect(promised.rewritten).toBe(true);
    expect(promised.text.toLowerCase()).toContain("can't promise");

    const refused = enforceNoPromiseGuard("I can't promise a discount or refund for this order.", 'en');
    expect(refused.rewritten).toBe(false);
  });
});

