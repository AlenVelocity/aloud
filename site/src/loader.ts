// Importing a chunk can take longer than a tour stop. By the time it
// resolves, its canvas may already have lost its context or been evicted.
export async function loadView<T>(
  pending: Promise<T>,
  slot: { gone?: boolean },
  open: (module: T) => void,
  fail: (reason: unknown) => void,
) {
  try {
    const module = await pending
    if (!slot.gone) open(module)
  } catch (error) {
    fail(error)
  }
}
