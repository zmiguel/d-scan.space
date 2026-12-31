import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seal, unseal } from '../../../src/lib/server/sealed-cookie.js';

const NAME = 'authjs.session-token';

/** Made by @auth/core 0.41.3 with the secret `test-secret`; expires in 2126. */
const AUTHJS_TOKEN =
	'eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2Q0JDLUhTNTEyIiwia2lkIjoiTFJrYUx2dmR5TWZyd3lPWGwtM3pIVDdILVE2ZnZYZWYyQzVhR0VDOFRWNk0xaG4ybGM0TXFPMzFCTzFjdWJNUUVnVnRQNHJEZV81aXFROTI4dHRDN3cifQ..mef-BYruQa6BCNtLm-fTxA.pevo6mz1Vm3_HHHFVJOiPRMvyYCTdKKrC_-8t5UUJ-Y4Rcg12xpchqLEfEYqKi2AfTnXAp96361p5C9jqZ_3QjzpR_13mgtEg31zs053ez-Lmy1DMTZNb3FdruCvD7tTQKgXDZa1_Vx4XhHBsSlKEwwmZqaXK_66yQxTJmyrRJ0tyLt3xvZsyDGixZQBqzmbhMI0jOKjXvDEA9h-RdJMtG2BOLx2appBTrsHl7jhlzRZ7JeU6ZeBwtvc0JgTD-1XQ0U_DrAxeg0mTyxebwmcmRF7ttE5z0Qabo_YFLOglDI4q3D_D_yy9a9IUi3Df6y9uiVjn3kj6Wx40jmUzSkOlRRq4tRoyP_fBSxiSi7jwAMHrcW7879PWNFaXEKddzjVQB4MSg0kuws6MK2J8TLkAiYQvBHT2tc-zfaPQKaNFsbEX7gG9I-5_juJRf5gBh26GIoXEWYfPw1WLYekEjlQiyMjaycDsTD90c5HQgJVOPaLf4i2js9hOjEHWsLAZLwPSUeH_RA7tlWRcCVtf4eiyTAK0ujhpIrJow0k1MX_610jDmHXp0MfqabGxhQ8tzP0.2MHtTrQY-Ugpc1PB3EVJtzSHjAgRY2QDCa5R6TLhElM';

beforeEach(() => vi.stubEnv('AUTH_SECRET', 'test-secret'));
afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

describe('sealed cookies', () => {
	it('reads sessions issued by Auth.js', () => {
		expect(unseal(NAME, AUTHJS_TOKEN)).toMatchObject({
			sub: 'user-1',
			characterId: 1001,
			characterOwnerHash: 'owner-a'
		});
	});

	it('returns what was sealed until it expires', () => {
		vi.useFakeTimers();
		const value = seal(NAME, { sub: 'user-ø' }, 60);

		vi.advanceTimersByTime(59_000);
		expect(unseal(NAME, value)).toMatchObject({ sub: 'user-ø' });
		vi.advanceTimersByTime(1_000);
		expect(unseal(NAME, value)).toBeNull();
	});

	it('rejects a value sealed for another cookie or with another secret', () => {
		const value = seal(NAME, { sub: 'user-1' }, 60);

		expect(unseal('authjs.state', value)).toBeNull();
		vi.stubEnv('AUTH_SECRET', 'other-secret');
		expect(unseal(NAME, value)).toBeNull();
	});

	it('rejects a value with any part changed', () => {
		const parts = seal(NAME, { sub: 'user-1' }, 60).split('.');

		for (const index of [0, 2, 3, 4]) {
			const changed = [...parts];
			changed[index] = (changed[index][0] === 'A' ? 'B' : 'A') + changed[index].slice(1);
			expect(unseal(NAME, changed.join('.'))).toBeNull();
		}
	});

	it.each([undefined, '', 'garbage', '....', 'a.b.c.d.e', 'a.b.c.d.e.f'])('rejects %j', (value) => {
		expect(unseal(NAME, value)).toBeNull();
	});

	it('refuses to work without a secret', () => {
		vi.stubEnv('AUTH_SECRET', '');
		expect(() => seal(NAME, {}, 60)).toThrow('AUTH_SECRET');
		expect(() => unseal(NAME, AUTHJS_TOKEN)).toThrow('AUTH_SECRET');
	});
});
