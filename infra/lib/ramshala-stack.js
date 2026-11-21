// Ramshala on AWS (Mumbai, ap-south-1):
//
//   Browser / WhatsApp ──HTTPS──▶ CloudFront ──(secret header, CloudFront IPs only)──▶ EC2 (Node.js app, port 8080)
//                                                                                     ├──▶ RDS PostgreSQL 17 + pgvector (private subnet)
//                                                                                     ├──▶ S3 (marks-sheet photos, logos)
//                                                                                        (marks-sheet photos are read on the EC2 server itself)
//
// No NAT gateway and no load balancer, to keep the monthly bill small. The app code is uploaded as a
// CDK asset (zip in S3); the instance installs Node.js 22 and runs it under systemd. A new deploy with
// changed code replaces the instance (about 3–5 minutes of downtime).
const path = require('node:path');
const cdk = require('aws-cdk-lib');
const ec2 = require('aws-cdk-lib/aws-ec2');
const rds = require('aws-cdk-lib/aws-rds');
const s3 = require('aws-cdk-lib/aws-s3');
const iam = require('aws-cdk-lib/aws-iam');
const sm = require('aws-cdk-lib/aws-secretsmanager');
const cf = require('aws-cdk-lib/aws-cloudfront');
const origins = require('aws-cdk-lib/aws-cloudfront-origins');
const acm = require('aws-cdk-lib/aws-certificatemanager');
const cw = require('aws-cdk-lib/aws-cloudwatch');
const cwActions = require('aws-cdk-lib/aws-cloudwatch-actions');
const sns = require('aws-cdk-lib/aws-sns');
const subs = require('aws-cdk-lib/aws-sns-subscriptions');
const logs = require('aws-cdk-lib/aws-logs');
const budgets = require('aws-cdk-lib/aws-budgets');
const cr = require('aws-cdk-lib/custom-resources');
const { Asset } = require('aws-cdk-lib/aws-s3-assets');

const APP_PORT = 8080;

class RamshalaStack extends cdk.Stack {
  constructor(scope, id, props = {}) {
    super(scope, id, props);
    const ctx = k => this.node.tryGetContext(k);
    const domainName = ctx('domainName') || '';          // e.g. app.ramshala.in (optional)
    const certificateArn = ctx('certificateArn') || '';  // ACM cert in us-east-1 for domainName (optional)
    const alertEmail = ctx('alertEmail') || '';
    const monthlyBudgetUsd = +(ctx('monthlyBudgetUsd') || 50);
    const instanceType = ctx('instanceType') || 't4g.medium'; // 4 GB: the photo reader (PaddleOCR) needs ~1 GB
    const dbInstanceType = ctx('dbInstanceType') || 't4g.micro';
    const allowSignup = String(ctx('allowSignup') ?? 'true');
    const wwwRedirect = String(ctx('wwwRedirect') ?? 'true') === 'true'; // certificate must also cover www.<domain>

    // ---------- Network: public subnets for the app, isolated subnets for the database ----------
    const vpc = new ec2.Vpc(this, 'Vpc', {
      maxAzs: 2, natGateways: 0,
      subnetConfiguration: [
        { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: 'db', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
    });
    vpc.addGatewayEndpoint('S3Endpoint', { service: ec2.GatewayVpcEndpointAwsService.S3 });

    const appSg = new ec2.SecurityGroup(this, 'AppSg', { vpc, description: 'Ramshala app: HTTP from CloudFront only', allowAllOutbound: true });
    const dbSg = new ec2.SecurityGroup(this, 'DbSg', { vpc, description: 'Ramshala database: Postgres from the app only', allowAllOutbound: false });
    dbSg.addIngressRule(appSg, ec2.Port.tcp(5432), 'Postgres from app');

    // CloudFront's origin-facing IP ranges (AWS-managed prefix list), looked up at deploy time.
    const pl = new cr.AwsCustomResource(this, 'CloudFrontPrefixList', {
      onUpdate: {
        service: 'EC2', action: 'describeManagedPrefixLists',
        parameters: { Filters: [{ Name: 'prefix-list-name', Values: ['com.amazonaws.global.cloudfront.origin-facing'] }] },
        physicalResourceId: cr.PhysicalResourceId.of('cloudfront-origin-facing'),
        outputPaths: ['PrefixLists.0.PrefixListId'],
      },
      policy: cr.AwsCustomResourcePolicy.fromSdkCalls({ resources: cr.AwsCustomResourcePolicy.ANY_RESOURCE }),
      installLatestAwsSdk: false,
    });
    appSg.addIngressRule(ec2.Peer.prefixList(pl.getResponseField('PrefixLists.0.PrefixListId')), ec2.Port.tcp(APP_PORT), 'HTTP from CloudFront');

    // ---------- Database: PostgreSQL 17 (pgvector is built in on RDS) ----------
    const db = new rds.DatabaseInstance(this, 'Db', {
      engine: rds.DatabaseInstanceEngine.postgres({ version: rds.PostgresEngineVersion.of('17', '17') }),
      instanceType: new ec2.InstanceType(dbInstanceType),
      vpc, vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED }, securityGroups: [dbSg],
      credentials: rds.Credentials.fromGeneratedSecret('ramshala', { secretName: `${id}/db`, excludeCharacters: ` %+~\`#$&*()|[]{}:;<>?!'/@"\\=,` }),
      databaseName: 'ramshala',
      allocatedStorage: 20, maxAllocatedStorage: 100, storageType: rds.StorageType.GP3, storageEncrypted: true,
      multiAz: false, publiclyAccessible: false,
      backupRetention: cdk.Duration.days(7), preferredBackupWindow: '20:30-21:00', // 2:00–2:30 AM IST
      preferredMaintenanceWindow: 'sun:21:30-sun:22:30',
      autoMinorVersionUpgrade: true, deletionProtection: true,
      cloudwatchLogsExports: ['postgresql'], cloudwatchLogsRetention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.SNAPSHOT,
    });

    // ---------- Files: private bucket for marks-sheet photos and logos ----------
    const uploads = new s3.Bucket(this, 'Uploads', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true,
      versioned: true, // deleted or overwritten files can be recovered for 30 days
      // Marks-sheet photos are kept about a year as proof, then deleted automatically.
      lifecycleRules: [{ id: 'sheet-photos', prefix: 'sheets/', expiration: cdk.Duration.days(400) }, { id: 'abort-uploads', abortIncompleteMultipartUploadAfter: cdk.Duration.days(2) }, { id: 'old-versions-30d', noncurrentVersionExpiration: cdk.Duration.days(30) }],
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ---------- Secrets ----------
    // ramshala/app holds APP_SECRET (generated). Add WA_APP_SECRET, WA_VERIFY_TOKEN, ADMIN_TOKEN keys later
    // in the Secrets Manager console, then restart the app (see README).
    const appSecret = new sm.Secret(this, 'AppSecret', {
      secretName: `${id}/app`, description: 'Ramshala app settings (JSON). Add WA_APP_SECRET, WA_VERIFY_TOKEN, ADMIN_TOKEN here.',
      generateSecretString: { secretStringTemplate: JSON.stringify({}), generateStringKey: 'APP_SECRET', passwordLength: 48, excludePunctuation: true },
    });
    // Password for the limited database user the app runs as (cannot alter or drop tables).
    const appDbSecret = new sm.Secret(this, 'AppDbUser', {
      secretName: `${id}/db-app`, description: 'Password of the limited ramshala_app database user',
      generateSecretString: { passwordLength: 40, excludePunctuation: true },
    });
    const originSecret = new sm.Secret(this, 'OriginVerify', {
      secretName: `${id}/origin-verify`, description: 'Header value CloudFront sends to the app',
      generateSecretString: { passwordLength: 40, excludePunctuation: true },
    });

    // ---------- App server ----------
    const repoRoot = path.join(__dirname, '..', '..');
    const code = new Asset(this, 'AppCode', {
      path: repoRoot,
      exclude: ['.git', '.claude', '**/node_modules', 'infra', 'server/.devdb', 'server/.uploads', 'server/test', 'src/img', '*.md', 'cdk.out', '.env*'],
    });
    const role = new iam.Role(this, 'AppRole', {
      assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'), iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchAgentServerPolicy')],
    });
    code.grantRead(role);
    uploads.grantReadWrite(role);
    db.secret.grantRead(role);
    appSecret.grantRead(role);
    originSecret.grantRead(role);
    appDbSecret.grantRead(role);

    const logGroup = new logs.LogGroup(this, 'AppLogs', { logGroupName: `/${id}/app`, retention: logs.RetentionDays.THREE_MONTHS, removalPolicy: cdk.RemovalPolicy.DESTROY });

    const eip = new ec2.CfnEIP(this, 'AppIp', { domain: 'vpc', tags: [{ key: 'Name', value: `${id}-app` }] });
    const ipDashed = cdk.Fn.join('-', cdk.Fn.split('.', eip.attrPublicIp));
    const ec2Dns = cdk.Fn.join('', ['ec2-', ipDashed, this.region === 'us-east-1' ? '.compute-1.amazonaws.com' : `.${this.region}.compute.amazonaws.com`]);
    const publicUrl = domainName ? `https://${domainName}` : '';

    const userData = ec2.UserData.forLinux();
    userData.addCommands(
      'set -euxo pipefail',
      'dnf install -y unzip jq amazon-cloudwatch-agent tar xz',
      // Node.js 22 (official build, matching the CPU)
      'ARCH=$(uname -m); [ "$ARCH" = "aarch64" ] && NARCH=arm64 || NARCH=x64',
      'NODE_TGZ=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o "node-v22[^ ]*-linux-${NARCH}.tar.xz" | head -1)',
      'mkdir -p /opt/node && curl -fsSL "https://nodejs.org/dist/latest-v22.x/${NODE_TGZ}" | tar -xJ -C /opt/node --strip-components=1',
      'ln -sf /opt/node/bin/node /usr/local/bin/node && ln -sf /opt/node/bin/npm /usr/local/bin/npm',
      'id ramshala || useradd --system --home /opt/ramshala --shell /sbin/nologin ramshala',
      'mkdir -p /opt/ramshala/bin /var/log/ramshala && rm -rf /opt/ramshala/app',
      `aws s3 cp s3://${code.s3BucketName}/${code.s3ObjectKey} /tmp/app.zip --region ${this.region}`,
      'unzip -q /tmp/app.zip -d /opt/ramshala/app && rm /tmp/app.zip',
      'cd /opt/ramshala/app/server && ONNXRUNTIME_NODE_INSTALL=skip /usr/local/bin/npm ci --omit=dev --no-audit --no-fund',
      'mkdir -p certs && curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o certs/rds-global-bundle.pem',
      'chown -R ramshala:ramshala /opt/ramshala /var/log/ramshala',
      // env.sh rebuilds /etc/ramshala.env from Secrets Manager on every (re)start
      `cat > /opt/ramshala/bin/env.sh <<'ENVSH'
#!/bin/bash
set -euo pipefail
R=${this.region}
DB=$(aws secretsmanager get-secret-value --region $R --secret-id ${db.secret.secretArn} --query SecretString --output text)
APP=$(aws secretsmanager get-secret-value --region $R --secret-id ${appSecret.secretArn} --query SecretString --output text)
ORIGIN=$(aws secretsmanager get-secret-value --region $R --secret-id ${originSecret.secretArn} --query SecretString --output text)
APPDBPW=$(aws secretsmanager get-secret-value --region $R --secret-id ${appDbSecret.secretArn} --query SecretString --output text)
APPSECRET=$(echo "$APP" | jq -r .APP_SECRET)
umask 077
# Master credentials: used only by db-bootstrap.js (migrations + creating the app user).
{
  echo "PGHOST=$(echo "$DB" | jq -r .host)"
  echo "PGPORT=$(echo "$DB" | jq -r .port)"
  echo "PGUSER=$(echo "$DB" | jq -r .username)"
  echo "PGPASSWORD=$(echo "$DB" | jq -r .password)"
  echo "PGDATABASE=ramshala"
  echo "DB_SSL=rds"
  echo "APP_DB_USER=ramshala_app"
  echo "APP_DB_PASSWORD=$APPDBPW"
} > /etc/ramshala-admin.env
chmod 600 /etc/ramshala-admin.env
# The app runs as the limited user.
{
  echo "NODE_ENV=production"
  echo "PORT=${APP_PORT}"
  echo "PGHOST=$(echo "$DB" | jq -r .host)"
  echo "PGPORT=$(echo "$DB" | jq -r .port)"
  echo "PGUSER=ramshala_app"
  echo "PGPASSWORD=$APPDBPW"
  echo "PGDATABASE=ramshala"
  echo "DB_SSL=rds"
  echo "SKIP_MIGRATIONS=true"
  echo "AWS_REGION=$R"
  echo "S3_BUCKET=${uploads.bucketName}"
  echo "STORAGE=s3"
  echo "OCR_PROVIDER=paddle"
  echo "ORIGIN_VERIFY=$ORIGIN"
  echo "COOKIE_SECURE=true"
  echo "ALLOW_SIGNUP=${allowSignup}"
  echo "PUBLIC_URL=${publicUrl}"
  echo "ADMIN_TOKEN=$(echo -n "admin:$APPSECRET" | sha256sum | cut -c1-40)"
  # every key in the ramshala/app secret becomes an environment variable (overrides the defaults above)
  echo "$APP" | jq -r 'to_entries[] | "\\(.key)=\\(.value)"'
} > /etc/ramshala.env
chmod 600 /etc/ramshala.env
ENVSH`,
      'chmod 700 /opt/ramshala/bin/env.sh',
      `cat > /etc/systemd/system/ramshala.service <<'UNIT'
[Unit]
Description=Ramshala API and web app
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ramshala
WorkingDirectory=/opt/ramshala/app/server
ExecStartPre=+/opt/ramshala/bin/env.sh
ExecStartPre=+/bin/bash -c 'set -a; . /etc/ramshala-admin.env; cd /opt/ramshala/app/server && /usr/local/bin/node scripts/db-bootstrap.js'
EnvironmentFile=/etc/ramshala.env
ExecStart=/usr/local/bin/node src/index.js
Restart=always
RestartSec=5
StandardOutput=append:/var/log/ramshala/app.log
StandardError=append:/var/log/ramshala/app.log
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
UNIT`,
      // ship logs to CloudWatch
      `cat > /opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json <<'CWA'
{"logs":{"logs_collected":{"files":{"collect_list":[{"file_path":"/var/log/ramshala/app.log","log_group_name":"${logGroup.logGroupName}","log_stream_name":"{instance_id}","timezone":"UTC"}]}}}}
CWA`,
      '/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json',
      `cat > /etc/logrotate.d/ramshala <<'LR'
/var/log/ramshala/app.log {
  weekly
  rotate 8
  compress
  missingok
  copytruncate
}
LR`,
      'systemctl daemon-reload && systemctl enable --now ramshala',
      `for i in $(seq 1 60); do curl -fs -H "x-origin-verify: $(aws secretsmanager get-secret-value --region ${this.region} --secret-id ${originSecret.secretArn} --query SecretString --output text)" http://127.0.0.1:${APP_PORT}/api/health && break; sleep 5; done`,
    );

    const instance = new ec2.Instance(this, 'App', {
      vpc, vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC }, securityGroup: appSg, role,
      instanceType: new ec2.InstanceType(instanceType),
      machineImage: ec2.MachineImage.latestAmazonLinux2023({ cpuType: instanceType.match(/^[a-z]+\dg/) ? ec2.AmazonLinuxCpuType.ARM_64 : ec2.AmazonLinuxCpuType.X86_64 }),
      userData, userDataCausesReplacement: true,
      blockDevices: [{ deviceName: '/dev/xvda', volume: ec2.BlockDeviceVolume.ebs(20, { volumeType: ec2.EbsDeviceVolumeType.GP3, encrypted: true }) }],
      requireImdsv2: true, ssmSessionPermissions: true,
    });
    instance.node.addDependency(db);
    new ec2.CfnEIPAssociation(this, 'AppIpAssoc', { allocationId: eip.attrAllocationId, instanceId: instance.instanceId });

    // ---------- CloudFront (HTTPS for the app and the WhatsApp webhook) ----------
    // Passes the viewer's Host to the app as X-Forwarded-Host (used for the cross-site request check).
    const hostFn = new cf.Function(this, 'ForwardHost', {
      // Also sends www.<domain> visitors to <domain> (one canonical address).
      code: cf.FunctionCode.fromInline("function handler(event){var r=event.request;var h=r.headers.host&&r.headers.host.value;if(h&&h.indexOf('www.')===0){var q=Object.keys(r.querystring).map(function(k){return k+'='+r.querystring[k].value}).join('&');return{statusCode:301,statusDescription:'Moved Permanently',headers:{location:{value:'https://'+h.slice(4)+r.uri+(q?'?'+q:'')}}};}if(h){r.headers['x-forwarded-host']={value:h};}return r;}"),
      runtime: cf.FunctionRuntime.JS_2_0,
    });
    const origin = new origins.HttpOrigin(ec2Dns, {
      protocolPolicy: cf.OriginProtocolPolicy.HTTP_ONLY, httpPort: APP_PORT,
      customHeaders: { 'X-Origin-Verify': originSecret.secretValue.unsafeUnwrap() },
      readTimeout: cdk.Duration.seconds(60),
    });
    const fnAssoc = [{ function: hostFn, eventType: cf.FunctionEventType.VIEWER_REQUEST }];
    const dist = new cf.Distribution(this, 'Cdn', {
      comment: 'Ramshala',
      defaultBehavior: {
        origin, viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS, allowedMethods: cf.AllowedMethods.ALLOW_ALL,
        cachePolicy: cf.CachePolicy.CACHING_DISABLED, originRequestPolicy: cf.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        functionAssociations: fnAssoc, compress: true,
      },
      additionalBehaviors: {
        '/img/*': { origin, viewerProtocolPolicy: cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS, cachePolicy: cf.CachePolicy.CACHING_OPTIMIZED, compress: true },
      },
      priceClass: cf.PriceClass.PRICE_CLASS_200, // includes India edge locations
      httpVersion: cf.HttpVersion.HTTP2_AND_3,
      ...(domainName && certificateArn ? { domainNames: wwwRedirect ? [domainName, `www.${domainName}`] : [domainName], certificate: acm.Certificate.fromCertificateArn(this, 'Cert', certificateArn), minimumProtocolVersion: cf.SecurityPolicyProtocol.TLS_V1_2_2021 } : {}),
    });

    // ---------- Monitoring ----------
    // Auto-recover the instance if the underlying AWS host fails.
    new cw.Alarm(this, 'AppRecover', {
      metric: new cw.Metric({ namespace: 'AWS/EC2', metricName: 'StatusCheckFailed_System', dimensionsMap: { InstanceId: instance.instanceId }, statistic: 'Maximum', period: cdk.Duration.minutes(1) }),
      threshold: 1, evaluationPeriods: 2, comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    }).addAlarmAction(new cwActions.Ec2Action(cwActions.Ec2InstanceAction.RECOVER));
    // The server itself stops responding (e.g. out of memory) → reboot it; the app restarts on boot.
    new cw.Alarm(this, 'AppReboot', {
      metric: new cw.Metric({ namespace: 'AWS/EC2', metricName: 'StatusCheckFailed_Instance', dimensionsMap: { InstanceId: instance.instanceId }, statistic: 'Maximum', period: cdk.Duration.minutes(1) }),
      threshold: 1, evaluationPeriods: 3, comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    }).addAlarmAction(new cwActions.Ec2Action(cwActions.Ec2InstanceAction.REBOOT));

    if (alertEmail) {
      const topic = new sns.Topic(this, 'Alerts', { displayName: 'Ramshala alerts' });
      topic.addSubscription(new subs.EmailSubscription(alertEmail));
      const alarm = (name, metric, threshold, op, desc) => new cw.Alarm(this, name, { metric, threshold, evaluationPeriods: 3, comparisonOperator: op, alarmDescription: desc, treatMissingData: cw.TreatMissingData.NOT_BREACHING }).addAlarmAction(new cwActions.SnsAction(topic));
      alarm('AppDown', new cw.Metric({ namespace: 'AWS/EC2', metricName: 'StatusCheckFailed', dimensionsMap: { InstanceId: instance.instanceId }, statistic: 'Maximum', period: cdk.Duration.minutes(5) }), 1, cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD, 'App server failing health checks');
      alarm('AppCpuHigh', new cw.Metric({ namespace: 'AWS/EC2', metricName: 'CPUUtilization', dimensionsMap: { InstanceId: instance.instanceId }, period: cdk.Duration.minutes(5) }), 85, cw.ComparisonOperator.GREATER_THAN_THRESHOLD, 'App server CPU above 85% for 15 minutes');
      // Any error logged by the app (JSON logs with "level":"error") → e-mail.
      const errors = new logs.MetricFilter(this, 'AppErrors', { logGroup, filterPattern: logs.FilterPattern.stringValue('$.level', '=', 'error'), metricNamespace: 'Ramshala', metricName: 'AppErrors', metricValue: '1', defaultValue: 0 });
      new cw.Alarm(this, 'AppErrorsAlarm', { metric: errors.metric({ statistic: 'Sum', period: cdk.Duration.minutes(5) }), threshold: 5, evaluationPeriods: 1, comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD, alarmDescription: '5+ app errors in 5 minutes', treatMissingData: cw.TreatMissingData.NOT_BREACHING }).addAlarmAction(new cwActions.SnsAction(topic));
      alarm('DbStorageLow', db.metricFreeStorageSpace({ period: cdk.Duration.minutes(15) }), 2 * 1024 ** 3, cw.ComparisonOperator.LESS_THAN_THRESHOLD, 'Database has less than 2 GB free');

      new budgets.CfnBudget(this, 'Budget', {
        budget: { budgetName: `${id}-monthly`, budgetType: 'COST', timeUnit: 'MONTHLY', budgetLimit: { amount: monthlyBudgetUsd, unit: 'USD' } },
        notificationsWithSubscribers: [80, 100].map(t => ({
          notification: { notificationType: t === 100 ? 'FORECASTED' : 'ACTUAL', comparisonOperator: 'GREATER_THAN', threshold: t, thresholdType: 'PERCENTAGE' },
          subscribers: [{ subscriptionType: 'EMAIL', address: alertEmail }],
        })),
      });
    }

    // ---------- Outputs ----------
    const url = domainName ? `https://${domainName}` : `https://${dist.distributionDomainName}`;
    new cdk.CfnOutput(this, 'AppUrl', { value: `${url}/app`, description: 'Ramshala app (owners and teachers log in here)' });
    new cdk.CfnOutput(this, 'SiteUrl', { value: url, description: 'Landing page' });
    new cdk.CfnOutput(this, 'CloudFrontDomain', { value: dist.distributionDomainName, description: 'Point your domain\'s CNAME here' });
    new cdk.CfnOutput(this, 'WhatsAppWebhookUrl', { value: `${url}/api/whatsapp/webhook` });
    new cdk.CfnOutput(this, 'InstanceId', { value: instance.instanceId, description: 'Connect: AWS console → EC2 → Connect → Session Manager' });
    new cdk.CfnOutput(this, 'AppSecretName', { value: appSecret.secretName });
    new cdk.CfnOutput(this, 'UploadsBucket', { value: uploads.bucketName });
    new cdk.CfnOutput(this, 'DatabaseEndpoint', { value: db.dbInstanceEndpointAddress });
    new cdk.CfnOutput(this, 'LogGroup', { value: logGroup.logGroupName });
  }
}
module.exports = { RamshalaStack };
