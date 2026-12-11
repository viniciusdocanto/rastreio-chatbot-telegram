import { describe, it, expect } from 'vitest';
import { RateLimiter } from '../util/rateLimiter';

describe('RateLimiter', () => {
  it('should allow up to the limit inside the window and block the rest', () => {
    const limiter = new RateLimiter(2, 60_000);
    expect(limiter.hit('u', 0)).toBe(true);
    expect(limiter.hit('u', 1)).toBe(true);
    expect(limiter.hit('u', 2)).toBe(false);
    expect(limiter.hit('outro', 2)).toBe(true);
  });

  it('should allow again after the window passes', () => {
    const limiter = new RateLimiter(1, 1000);
    expect(limiter.hit('u', 0)).toBe(true);
    expect(limiter.hit('u', 500)).toBe(false);
    expect(limiter.hit('u', 1000)).toBe(true);
  });

  it('should warn only once per window', () => {
    const limiter = new RateLimiter(1, 1000);
    expect(limiter.shouldWarn('u', 0)).toBe(true);
    expect(limiter.shouldWarn('u', 500)).toBe(false);
    expect(limiter.shouldWarn('u', 1500)).toBe(true);
  });

  it('should drop idle keys on cleanup', () => {
    const limiter = new RateLimiter(1, 1000);
    limiter.hit('u', 0);
    limiter.cleanup(5000);
    expect(limiter.hit('u', 5000)).toBe(true);
  });
});
