import mongoose, { ConnectOptions } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectWithRetries } from '../../../src/config/database';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MongoDB startup connection retries', () => {
  it('retries transient server selection failures with the configured delay', async () => {
    const transientError = Object.assign(new Error('Server selection failed'), {
      name: 'MongooseServerSelectionError',
    });
    const connect = vi.fn(
      async (_uri: string, _options: ConnectOptions) => mongoose
    )
      .mockImplementationOnce(async () => {
        throw transientError;
      })
      .mockImplementationOnce(async () => mongoose);

    vi.useFakeTimers();
    const pendingConnection = connectWithRetries(
      'mongodb://127.0.0.1:27017/lbi_test',
      {},
      3,
      1000,
      connect
    );
    await vi.advanceTimersByTimeAsync(1000);

    await expect(pendingConnection).resolves.toBe(mongoose);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('does not retry non-transient authentication/configuration failures', async () => {
    const authenticationError = Object.assign(new Error('Authentication failed'), {
      name: 'MongoServerError',
    });
    const connect = vi.fn(async (_uri: string, _options: ConnectOptions) => {
      throw authenticationError;
    });

    await expect(
      connectWithRetries(
        'mongodb://127.0.0.1:27017/lbi_test',
        {},
        3,
        1000,
        connect
      )
    ).rejects.toBe(authenticationError);
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
