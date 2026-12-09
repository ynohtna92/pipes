import assert from 'node:assert/strict';

export async function expectRejection(promise: PromiseLike<unknown>, message: string) {
  await assert.rejects(
    Promise.resolve(promise),
    (error) => error instanceof Error && error.message.includes(message),
  );
}
