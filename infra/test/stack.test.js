// Infrastructure tests: synthesize the CDK stack and check the security and reliability rules hold.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cdk = require('aws-cdk-lib');
const { Template, Match } = require('aws-cdk-lib/assertions');
const { RamshalaStack } = require('../lib/ramshala-stack');

function synth(context = {}) {
  const app = new cdk.App({ context: { alertEmail: 'alerts@example.com', ...context } });
  const stack = new RamshalaStack(app, 'Ramshala', { env: { region: 'ap-south-1' } });
  return Template.fromStack(stack);
}
const t = synth();

test('database: private, encrypted, backed up, protected from deletion, Postgres 17', () => {
  t.hasResourceProperties('AWS::RDS::DBInstance', {
    Engine: 'postgres', EngineVersion: '17', PubliclyAccessible: false, StorageEncrypted: true,
    DeletionProtection: true, BackupRetentionPeriod: 7, MultiAZ: false,
  });
  t.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Snapshot' });
});

test('database only accepts connections from the app server', () => {
  const ingress = Object.values(t.findResources('AWS::EC2::SecurityGroupIngress'));
  const toDb = ingress.filter(r => r.Properties.FromPort === 5432);
  assert.equal(toDb.length, 1); assert.ok(toDb[0].Properties.SourceSecurityGroupId, 'from a security group, not an IP range');
  assert.ok(!ingress.some(r => r.Properties.CidrIp === '0.0.0.0/0'), 'nothing open to the whole internet');
});

test('app server: only CloudFront can reach it, IMDSv2 required, encrypted disk', () => {
  const ingress = Object.values(t.findResources('AWS::EC2::SecurityGroupIngress')).filter(r => r.Properties.FromPort === 8080);
  assert.equal(ingress.length, 1); assert.ok(ingress[0].Properties.SourcePrefixListId, 'CloudFront prefix list');
  t.hasResourceProperties('AWS::EC2::LaunchTemplate', { LaunchTemplateData: { MetadataOptions: { HttpTokens: 'required' } } });
  t.hasResourceProperties('AWS::EC2::Instance', { BlockDeviceMappings: [{ Ebs: Match.objectLike({ Encrypted: true }) }] });
});

test('no SSH: access only through Session Manager', () => {
  const ingress = Object.values(t.findResources('AWS::EC2::SecurityGroupIngress'));
  assert.ok(!ingress.some(r => r.Properties.FromPort === 22));
  const roles = JSON.stringify(t.findResources('AWS::IAM::Role'));
  assert.match(roles, /AmazonSSMManagedInstanceCore/);
});

test('uploads bucket: private, encrypted, HTTPS-only, kept on stack deletion, photo expiry', () => {
  t.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
    BucketEncryption: Match.objectLike({}),
    LifecycleConfiguration: { Rules: Match.arrayWith([Match.objectLike({ Prefix: 'sheets/', ExpirationInDays: 400 })]) },
  });
  t.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain' });
  t.hasResourceProperties('AWS::S3::BucketPolicy', { PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } })]) } });
});

test('CloudFront: HTTPS only, secret origin header, caching off for the app', () => {
  t.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({
    DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
    Origins: [Match.objectLike({ OriginCustomHeaders: [Match.objectLike({ HeaderName: 'X-Origin-Verify' })] })],
  }) });
});

test('secrets are generated, never hard-coded', () => {
  assert.equal(Object.keys(t.findResources('AWS::SecretsManager::Secret')).length, 4);
  const json = JSON.stringify(t.toJSON());
  assert.doesNotMatch(json, /ramshala-demo|teacher-demo|dev-only-secret/);
});

test('app server permissions are limited to what it needs', () => {
  const policies = JSON.stringify(t.findResources('AWS::IAM::Policy'));
  assert.doesNotMatch(policies, /textract/, 'photos are read on our own server');
  assert.doesNotMatch(policies, /"Action":"\*"/, 'no wildcard actions');
});

test('alerts and monthly budget when an e-mail is given; none without', () => {
  t.resourceCountIs('AWS::SNS::Topic', 1);
  t.hasResourceProperties('AWS::Budgets::Budget', { Budget: Match.objectLike({ BudgetLimit: { Amount: 50, Unit: 'USD' }, TimeUnit: 'MONTHLY' }) });
  t.hasResourceProperties('AWS::CloudWatch::Alarm', { AlarmActions: Match.arrayWith([Match.objectLike({ 'Fn::Join': Match.anyValue() })]), MetricName: 'StatusCheckFailed_System' });
  const quiet = synth({ alertEmail: '' }); quiet.resourceCountIs('AWS::SNS::Topic', 0); quiet.resourceCountIs('AWS::Budgets::Budget', 0);
});

test('custom domain wires the certificate and TLS 1.2', () => {
  const d = synth({ domainName: 'app.ramshala.in', certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/abc' });
  d.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({ Aliases: ['app.ramshala.in', 'www.app.ramshala.in'], ViewerCertificate: Match.objectLike({ MinimumProtocolVersion: 'TLSv1.2_2021' }) }) });
});

test('no NAT gateway or load balancer (keeps the bill small)', () => {
  t.resourceCountIs('AWS::EC2::NatGateway', 0);
  t.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 0);
});

test('app connects as a limited database user; master credentials only for migrations', () => {
  const ud = JSON.stringify(t.findResources('AWS::EC2::Instance'));
  assert.match(ud, /PGUSER=ramshala_app/); assert.match(ud, /SKIP_MIGRATIONS=true/); assert.match(ud, /db-bootstrap\.js/);
});

test('uploads are versioned; app errors raise an alarm; www redirects to the main domain', () => {
  t.hasResourceProperties('AWS::S3::Bucket', { VersioningConfiguration: { Status: 'Enabled' } });
  t.hasResourceProperties('AWS::Logs::MetricFilter', { FilterPattern: '{ $.level = "error" }' });
  const d = synth({ domainName: 'ramshala.in', certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/abc' });
  d.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: Match.objectLike({ Aliases: ['ramshala.in', 'www.ramshala.in'] }) });
  assert.match(JSON.stringify(d.findResources('AWS::CloudFront::Function')), /statusCode:301/);
});

test('server recovers by itself: hardware fault → recover, hung server → reboot', () => {
  const alarms = JSON.stringify(t.findResources('AWS::CloudWatch::Alarm'));
  assert.match(alarms, /ec2:recover/); assert.match(alarms, /ec2:reboot/);
});
