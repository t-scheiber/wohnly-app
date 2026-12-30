// Sends an alert through the mailbox the API uses. It needs only Node and curl,
// so it still works while node_modules is missing or the API can't start.
//   echo "text" | node --env-file=apps/api/.env deploy/send-alert.mjs "Subject"
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const { SMTP_HOST, SMTP_PORT = '587', SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, ALERT_EMAIL = 't@wohnly.app' } = process.env;
if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) throw new Error('SMTP settings are missing');

const mail = [
  `From: Wohnly <${SMTP_USER}>`,
  `To: ${ALERT_EMAIL}`,
  `Subject: [Wohnly] ${process.argv[2]}`,
  `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
  `Message-ID: <${randomUUID()}@wohnly.app>`,
  'Content-Type: text/plain; charset=utf-8',
  '',
  ...readFileSync(0, 'utf8').split(/\r?\n/),
].join('\r\n');

// curl reads the login from the environment, so it never shows in the process list.
const result = spawnSync('curl', [
  '--silent', '--show-error', '--ssl-reqd', '--max-time', '30',
  '--url', `${SMTP_SECURE === 'true' ? 'smtps' : 'smtp'}://${SMTP_HOST}:${SMTP_PORT}`,
  '--variable', '%SMTP_USER', '--variable', '%SMTP_PASSWORD',
  '--expand-user', '{{SMTP_USER}}:{{SMTP_PASSWORD}}',
  '--mail-from', SMTP_USER, '--mail-rcpt', ALERT_EMAIL, '--upload-file', '-',
], { input: mail, encoding: 'utf8' });
if (result.status !== 0) throw new Error(`Alert not sent: ${result.stderr?.trim() || result.error}`);
