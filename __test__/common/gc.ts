export async function gcUntil(_name: string, condition: () => boolean, tries = 20) {
  for (let i = 0; i < tries; i++) {
    if (global.gc) global.gc();
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
