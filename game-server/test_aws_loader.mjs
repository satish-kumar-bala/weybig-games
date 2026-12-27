// Test-only module loader: every "@aws-sdk/*" import resolves to test_aws_stub.mjs. deploy.py zips index.mjs only.
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("@aws-sdk/")) return { url: new URL("./test_aws_stub.mjs", import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
