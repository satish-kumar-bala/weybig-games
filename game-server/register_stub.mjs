// Test-only: send every "@aws-sdk/*" import to test_aws_stub.mjs.
import { register } from 'node:module';
register('./test_aws_loader.mjs', import.meta.url);
