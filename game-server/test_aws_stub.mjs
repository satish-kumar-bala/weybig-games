// Test-only: an in-memory stand-in for the DynamoDB document client (table key `pk` only).
export const TABLE = new Map();
class Cmd { constructor(input) { this.input = input; } }
export class GetCommand extends Cmd {}
export class PutCommand extends Cmd {}
export class UpdateCommand extends Cmd {}
export class ScanCommand extends Cmd {}
export class DeleteCommand extends Cmd {}
export class DynamoDBClient { constructor() {} }
function update({ Key, UpdateExpression, ExpressionAttributeValues: v = {}, ConditionExpression }) {
  const cur = structuredClone(TABLE.get(Key.pk) || { ...Key });
  if (ConditionExpression === 'attribute_exists(pk)' && !TABLE.has(Key.pk)) { const e = new Error('cond'); e.name = 'ConditionalCheckFailedException'; throw e; }
  const parts = UpdateExpression.split(/\b(?=SET |REMOVE |ADD )/);
  for (const part of parts) {
    const [verb, ...rest] = part.trim().split(' ');
    const body = rest.join(' ');
    if (verb === 'SET') for (const a of body.split(/,(?![^(]*\))/)) {
      const [f, e] = a.split('=').map((x) => x.trim());
      const m = e.match(/^if_not_exists\((\w+),\s*(:\w+)\)$/);
      cur[f] = m ? (cur[m[1]] ?? v[m[2]]) : v[e];
    }
    if (verb === 'REMOVE') for (const f of body.split(',')) delete cur[f.trim()];
    if (verb === 'ADD') { const [f, e] = body.trim().split(/\s+/); cur[f] = (cur[f] || 0) + v[e]; }
  }
  TABLE.set(Key.pk, cur);
  return { Attributes: structuredClone(cur) };
}
export const DynamoDBDocumentClient = {
  from: () => ({
    async send(c) {
      const i = c.input;
      if (c instanceof GetCommand) return { Item: structuredClone(TABLE.get(i.Key.pk)) };
      if (c instanceof PutCommand) {
        if (i.ConditionExpression === 'attribute_not_exists(pk)' && TABLE.has(i.Item.pk)) { const e = new Error('cond'); e.name = 'ConditionalCheckFailedException'; throw e; }
        TABLE.set(i.Item.pk, structuredClone(i.Item)); return {};
      }
      if (c instanceof DeleteCommand) { TABLE.delete(i.Key.pk); return {}; }
      if (c instanceof UpdateCommand) return update(i);
      if (c instanceof ScanCommand) return { Items: [...TABLE.values()].map((x) => structuredClone(x)) };
      throw new Error(`stub: ${c.constructor.name} not supported`);
    },
  }),
};
// 20-Dec: SES mail (ses_mail.mjs). Tests never send: every SendEmail is recorded and succeeds.
export const SES_SENT = [];
export class AssumeRoleCommand { constructor(input) { this.input = input; } }
export class SendEmailCommand { constructor(input) { this.input = input; } }
export class SESv2Client { constructor() {} async send(c) { SES_SENT.push(c.input); return { MessageId: "test" }; } }
export class STSClient { constructor() {} async send() { return { Credentials: { AccessKeyId: "a", SecretAccessKey: "s", SessionToken: "t", Expiration: new Date(Date.now() + 3600e3) } }; } }
