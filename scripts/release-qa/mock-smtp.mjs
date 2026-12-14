import { SMTPServer } from 'smtp-server';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [portText] = process.argv.slice(2);
const mailbox = process.env.QA_OTP_DIR;
const port = Number(portText);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || !mailbox) throw Error('Invalid local mock SMTP configuration');
const server = new SMTPServer({
  authOptional: true,
  disabledCommands: ['STARTTLS'],
  onMailFrom(address, _session, callback) { callback(address.address.endsWith('@example.test') ? null : Error('Synthetic sender required')); },
  onRcptTo(address, _session, callback) { callback(/^[^@\s]+@[^@\s]+\.test$/i.test(address.address) ? null : Error('Synthetic recipient required')); },
  onAuth(_auth, _session, callback) { callback(null, { user: 'qa' }); },
  onData(stream, session, callback) {
    let message = '';
    stream.on('data', (part) => { message += part.toString('utf8'); if (message.length > 100_000) stream.destroy(Error('Message too large')); });
    stream.on('end', async () => {
      try {
        const code = message.match(/>(\d{6})<|\r?\n\r?\n(\d{6})\r?\n/)?.slice(1).find(Boolean);
        if (!code || session.envelope.rcptTo.length !== 1) throw Error('Invalid QA OTP message');
        const email = session.envelope.rcptTo[0].address.toLowerCase();
        const file = join(mailbox, `${createHash('sha256').update(email).digest('hex')}.json`);
        await writeFile(file, JSON.stringify({ code, deliveredAt: Date.now() }), { mode: 0o600 });
        callback(null, 'Accepted');
      } catch (error) { process.stderr.write(`Mock SMTP rejected message: ${error.message}\n`); callback(error); }
    });
    stream.on('error', callback);
  },
});
server.listen(port, '127.0.0.1', () => process.stdout.write('READY\n'));
process.on('SIGTERM', () => server.close());
