// File storage: S3 on AWS (private bucket, server-side encryption), local folder in development.
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { config } from '../config.js';

let s3;
const client = () => (s3 ||= new S3Client({ region: config.awsRegion }));
const localPath = key => { const root = resolve(config.localUploadDir); const p = resolve(root, key); if (!p.startsWith(root)) throw new Error('bad key'); return p; };

export async function putFile(key, body, contentType) {
  if (config.storage === 's3') {
    await client().send(new PutObjectCommand({ Bucket: config.s3Bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: 'AES256' }));
  } else {
    const p = localPath(key); await mkdir(dirname(p), { recursive: true }); await writeFile(p, body);
  }
  return key;
}
export async function getFile(key) {
  if (config.storage === 's3') {
    const r = await client().send(new GetObjectCommand({ Bucket: config.s3Bucket, Key: key }));
    return { body: Buffer.from(await r.Body.transformToByteArray()), contentType: r.ContentType };
  }
  return { body: await readFile(localPath(key)), contentType: 'application/octet-stream' };
}
export async function deleteFile(key) {
  if (!key) return;
  if (config.storage === 's3') await client().send(new DeleteObjectCommand({ Bucket: config.s3Bucket, Key: key }));
  else await rm(localPath(key), { force: true });
}
export const storageInfo = () => (config.storage === 's3' ? `s3://${config.s3Bucket}` : join(config.localUploadDir));
