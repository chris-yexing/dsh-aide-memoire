/**
 * Minimal stand-in for @deepseek-ai/dsh-tools used only by local tests.
 *
 * It mirrors the official defineTool contract (schema.ts:578-601):
 *  - converts field-level `required` into object-level JSON Schema `required`
 *  - wraps execute with argument validation
 *  - passes through the rest of the definition
 * In production the real package is supplied by the DSH host as a peer dep.
 */
export function defineTool(spec) {
  const parameters = { ...spec.parameters }
  const required = []
  for (const [key, value] of Object.entries(parameters)) {
    if (value && value.required === true) {
      required.push(key)
      const copy = { ...value }
      delete copy.required
      parameters[key] = copy
    }
  }
  if (required.length) parameters.required = required
  return {
    name: spec.name,
    description: spec.description,
    parameters,
    output: spec.output,
    async execute(args, exec) {
      for (const key of required) {
        if (args[key] === undefined || args[key] === null) {
          throw new Error(`missing required argument: ${key}`)
        }
      }
      return spec.execute(args, exec)
    },
  }
}
