/** Test-only loader: redirect the host-provided peer to a local mock. */
export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@deepseek-ai/dsh-tools') {
    return { url: new URL('./dsh-tools-mock.mjs', import.meta.url).href, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}
