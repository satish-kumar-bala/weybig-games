# -*- coding: utf-8 -*-
"""Create / update the Weybig games server on AWS (its own table, role and function; nothing shared).

  python deploy.py

Reads its settings from deploy_settings.json next to this file (NOT in git; copy deploy_settings.example.json):
  profile, region, account          the AWS profile and the account it must be (refuses any other)
  owner_check_url                   the admin server address that checks the admin password
  waitlist_url                      the public waitlist server address (for "tell me about Scouter")
  origins                           websites allowed to call this server

Resources: DynamoDB table `weybig-games` (on-demand), IAM role `weybig-games-role` (this table only),
Lambda `weybig-games` (Node 22) + public Function URL. Everything tagged app=weybig-games.
"""
import io
import json
import os
import sys
import time
import zipfile

import boto3

HERE = os.path.dirname(os.path.abspath(__file__))
cfg_path = os.path.join(HERE, 'deploy_settings.json')
if not os.path.exists(cfg_path):
    raise SystemExit('Missing deploy_settings.json (copy deploy_settings.example.json and fill it in).')
cfg = json.load(open(cfg_path))
PROFILE, REGION, ACCOUNT = cfg['profile'], cfg['region'], cfg['account']
TABLE, ROLE, FN = 'weybig-games', 'weybig-games-role', 'weybig-games'
TAGS = {'app': 'weybig-games', 'feature': 'games', 'side': 'website'}

s = boto3.Session(profile_name=PROFILE, region_name=REGION)
if s.client('sts').get_caller_identity()['Account'] != ACCOUNT:
    raise SystemExit('REFUSING: profile %s is not account %s' % (PROFILE, ACCOUNT))
ddb, iam, lam = s.client('dynamodb'), s.client('iam'), s.client('lambda')

# --- table --------------------------------------------------------------------
table_arn = 'arn:aws:dynamodb:%s:%s:table/%s' % (REGION, ACCOUNT, TABLE)
try:
    ddb.describe_table(TableName=TABLE)
    print('EXISTS  table', TABLE)
except ddb.exceptions.ResourceNotFoundException:
    ddb.create_table(TableName=TABLE, BillingMode='PAY_PER_REQUEST',
                     AttributeDefinitions=[{'AttributeName': 'pk', 'AttributeType': 'S'}],
                     KeySchema=[{'AttributeName': 'pk', 'KeyType': 'HASH'}],
                     Tags=[{'Key': k, 'Value': v} for k, v in TAGS.items()])
    ddb.get_waiter('table_exists').wait(TableName=TABLE)
    print('CREATED table', TABLE)
try:
    ddb.update_continuous_backups(TableName=TABLE, PointInTimeRecoverySpecification={'PointInTimeRecoveryEnabled': True})
except Exception as e:
    print('note: point-in-time recovery not set:', type(e).__name__)

# --- role: this one table only --------------------------------------------------
trust = {'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow', 'Principal': {'Service': 'lambda.amazonaws.com'}, 'Action': 'sts:AssumeRole'}]}
try:
    role_arn = iam.get_role(RoleName=ROLE)['Role']['Arn']
    print('EXISTS  role', ROLE)
except iam.exceptions.NoSuchEntityException:
    role_arn = iam.create_role(RoleName=ROLE, AssumeRolePolicyDocument=json.dumps(trust),
                               Tags=[{'Key': k, 'Value': v} for k, v in TAGS.items()])['Role']['Arn']
    print('CREATED role', ROLE)
    time.sleep(10)
iam.attach_role_policy(RoleName=ROLE, PolicyArn='arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole')
iam.put_role_policy(RoleName=ROLE, PolicyName='weybig-games-table', PolicyDocument=json.dumps({
    'Version': '2012-10-17', 'Statement': [{'Effect': 'Allow',
        'Action': ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Scan'], 'Resource': table_arn}]}))

# --- function ---------------------------------------------------------------------
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    z.write(os.path.join(HERE, 'index.mjs'), 'index.mjs')
env = {'Variables': {'TABLE': TABLE, 'OWNER_CHECK_URL': cfg['owner_check_url'], 'WAITLIST_URL': cfg['waitlist_url']}}
try:
    lam.get_function(FunctionName=FN)
    lam.update_function_code(FunctionName=FN, ZipFile=buf.getvalue())
    lam.get_waiter('function_updated_v2').wait(FunctionName=FN)
    lam.update_function_configuration(FunctionName=FN, Environment=env)
    lam.get_waiter('function_updated_v2').wait(FunctionName=FN)
    print('UPDATED function', FN)
except lam.exceptions.ResourceNotFoundException:
    for i in range(6):
        try:
            lam.create_function(FunctionName=FN, Runtime='nodejs22.x', Role=role_arn, Handler='index.handler',
                                Code={'ZipFile': buf.getvalue()}, Timeout=15, MemorySize=256, Environment=env, Tags=TAGS)
            break
        except lam.exceptions.InvalidParameterValueException:
            time.sleep(5)  # a brand-new role takes a few seconds to be usable
    lam.get_waiter('function_active_v2').wait(FunctionName=FN)
    print('CREATED function', FN)

cors = {'AllowOrigins': cfg['origins'], 'AllowMethods': ['POST'], 'AllowHeaders': ['content-type'], 'MaxAge': 3600}
try:
    url = lam.get_function_url_config(FunctionName=FN)['FunctionUrl']
    lam.update_function_url_config(FunctionName=FN, AuthType='NONE', Cors=cors)
except lam.exceptions.ResourceNotFoundException:
    url = lam.create_function_url_config(FunctionName=FN, AuthType='NONE', Cors=cors)['FunctionUrl']
    lam.add_permission(FunctionName=FN, StatementId='public-url', Action='lambda:InvokeFunctionUrl',
                       Principal='*', FunctionUrlAuthType='NONE')
try:
    lam.add_permission(FunctionName=FN, StatementId='public-url-invoke', Action='lambda:InvokeFunction',
                       Principal='*', InvokedViaFunctionUrl=True)
except lam.exceptions.ResourceConflictException:
    pass
print('URL', url)
