#!/usr/bin/env node
const cdk = require('aws-cdk-lib');
const { RamshalaStack } = require('../lib/ramshala-stack');

const app = new cdk.App();
new RamshalaStack(app, app.node.tryGetContext('stackName') || 'Ramshala', {
  // Account comes from your AWS credentials at deploy time; region defaults to Mumbai (data stays in India).
  env: { region: app.node.tryGetContext('region') || 'ap-south-1' },
  description: 'Ramshala tuition centre management — Theramify Technologies',
  tags: { project: 'ramshala', owner: 'theramify' },
});
