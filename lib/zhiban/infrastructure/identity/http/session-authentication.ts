import { createHash } from 'node:crypto';
import { IdentityPortError } from '@/lib/zhiban/application/identity/ports/errors';

// Process-local coordination across HTTP facades. Keep only a digest and a
// completion signal, never a session, credential or authorization decision.
const pending = new Map<string, Promise<void>>();

/** Queue only authentication/touch. Each caller still obtains its own handle. */
export function sessionAuthentication<T>(
  authenticate: (token: string) => Promise<T>,
  observe: (code: string) => void = () => {},
) {
  return async (token: string): Promise<T> => {
    const key = createHash('sha256').update(token).digest('hex');
    const previous = pending.get(key) ?? Promise.resolve();
    let release!: () => void;
    const slot = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => slot);
    pending.set(key, tail);
    await previous;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await authenticate(token);
        } catch (error) {
          // Other processes or independent entrypoints may touch this Session outside our queue.
          if (!(error instanceof IdentityPortError) || error.code !== 'STALE_WRITE' || attempt >= 2)
            throw error;
          observe('SESSION_TOUCH_RETRY');
        }
      }
    } finally {
      release();
      if (pending.get(key) === tail) pending.delete(key);
    }
  };
}
