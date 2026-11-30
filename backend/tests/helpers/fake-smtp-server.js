/**
 * Fake SMTP server for the automated tests (never used by the website).
 * Speaks enough SMTP for the built-in client: greeting, EHLO, STARTTLS, AUTH PLAIN / LOGIN,
 * MAIL FROM, RCPT TO, DATA and QUIT. Received messages are kept in `server.messages`.
 * The certificate below is a self-signed TEST certificate for "localhost" only.
 */
const net = require('net');
const tls = require('tls');

const TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDKDYId+AAKZY3d
qddN4A8tI7KOSkTK1m6Bz+MQ8+NEb8z5kIS08WmzREOD75ZU0LBSCOlDO3j2Lf+B
iZud/Q6x6FFXPD8dGjU/sf/6sdave8qofoShSrnGfRKWb284kgZiL8N4M5Q1+Xfs
Fjr5z+KTiypXRLTlb0r+zvdUTxFHUQdDhrLoBHyb1GIUt8pqZRTC/co7pc5kamWl
QmxWAvNGA96wLLi4EaiM1Ssp/B5kxDvFufBg+IG4oXVOY3xD/GpswWthwiX+BLMi
2T4bp1HA1wKCsflI7OB1b7aAhtSwLLUh9t7Yifsgby7BODK24iAy3hun4sH9wXlt
XoGiD6jrAgMBAAECggEAUNPwjl6MXZxckSUFTVDpoUwbfNJ3DJGVaXapRjnaW6FB
5UAL5nqAp0cSny/z+n/1WQvZjJy4+fpSsRZEW4JFI6RlDbm7IcA/NvjVBwunb1Hd
M2RRWFiVUrLsAaQYYRABX7vtvSMdEi5268nE0/R2lkFgscJ5fyLzZFWVGXP73IP2
mUBX/CTMTGrX9Tc37Bzn/fQ4z1lHZuBgcZW0rV4oY0M5rfg65kYZw0XiMFA1M94A
P6bkZIfARkbFmD178ac3I/f4iSfDXpPcgN3fkDAqNEXVs5HPCB4vh+zzsrLtGu1W
X1StDHqCXCDpx+p5e2Bykal2OESPsZZ1dCInivs0CQKBgQDo2ItrueDrsforKYD/
kIMDnL8mDCE4yht0WLtorOQsoZwwVMqU5/hH+hjbxPVPDhHhRWGGSRinE2bnQK0b
6PO2KdqvGY+tkbHbndpd5YgUYCaaVApHMsrB4vqLWyzReVAhOjaVNxtxgbmzKTkk
RmTJu4sT42utsinK3LuNh07MtwKBgQDeJROyeDI6b4J3NW73lGtCZ1f0Ig+0MaSn
UoB9K9negL+NxTktrha9jHDap/+eO0GKk34ThoQvdgGjUiRxGcP2hcJCcnmmTc6K
LSOqM9b6O0zCRttORdndSNZUnqvfICUMUQX+aXSQXvFrTFZWuoaiXZ+bHmZX0QFp
xucOL0B5bQKBgQDRf/SBqq7aojnql98/EnEu0NuTihpiFEZ7elK0rcpm9cmoGsJj
FAvqBvZS1nW4+XnQ7DIBNsd9nBFcRG78y65r2mCuZxtFGe+jH/YXwaucWZ6iALd2
tBaGOIkg1ZoPp00XeF8gBoMkr4m7z31gTA3nDFzoOhjqIYFEyzHc9z9JJQKBgHdr
WSZlBSNy1KD/AZNonyyIX7jnIqgM0+X7LQWdMDcz4UX2UyGiZ6koOXbiP0Exu68i
UPFwK9lTx9ejjeGbJ0R8bYzI+2qSg0i2sWiLC7Njc4UxEC4I0PDregTtc5m0LxZq
7BzzVe1SjNfQps1i4oOgbu+1rPDic68IdSej8TYVAoGBAIqBNzVeTuaWowiLo3QQ
05ZsfnVger4UD/8WjB6XILxx37hKjGmLxZi53gz+v37txAOCXbDFdgqHUeA3cwMt
QCriDht2db7PUw4UngrqpgmqroyP08vOLLMbOShrRUdUAc+/1qBYPzNNy2qfUCrD
3skuynBVKWqwT/YuNBcS8N46
-----END PRIVATE KEY-----`;
const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUDdZVIJF6R/SmaZ5hFitEJN71ESkwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTEyNzA1NTU0MloYDzIxMjYx
MTAzMDU1NTQyWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQDKDYId+AAKZY3dqddN4A8tI7KOSkTK1m6Bz+MQ8+NE
b8z5kIS08WmzREOD75ZU0LBSCOlDO3j2Lf+BiZud/Q6x6FFXPD8dGjU/sf/6sdav
e8qofoShSrnGfRKWb284kgZiL8N4M5Q1+XfsFjr5z+KTiypXRLTlb0r+zvdUTxFH
UQdDhrLoBHyb1GIUt8pqZRTC/co7pc5kamWlQmxWAvNGA96wLLi4EaiM1Ssp/B5k
xDvFufBg+IG4oXVOY3xD/GpswWthwiX+BLMi2T4bp1HA1wKCsflI7OB1b7aAhtSw
LLUh9t7Yifsgby7BODK24iAy3hun4sH9wXltXoGiD6jrAgMBAAGjbzBtMB0GA1Ud
DgQWBBTMhArydVi7fyJFUKdUq12WYTUe5DAfBgNVHSMEGDAWgBTMhArydVi7fyJF
UKdUq12WYTUe5DAPBgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9z
dIcEfwAAATANBgkqhkiG9w0BAQsFAAOCAQEAL0UqpcPpFURmcJuIChioeE1pWZF6
6StBk2hnuNcXRxFbO7B/jIduvYOCGhHzvBzBUEgAOonzeX/XjVDJ2dqiq0XM6K4A
yvkjtgo4yv2IbfJg2SSRZAJU/WrXP+0aoUS+qxh6vfTpx7riVf+L9GobdxdA43Yq
QDm9pR+iGj2k389OXOLhwfUl/LefTlvGT1bVAv2GSEicysU99uNxmq/ueBscw223
2+/yb0OdWvMmOIa3ynLDTbOj1NymvghS7pg5GhiYsPhVl+n1Sp/XsmBwOHD70HTA
LuzzcdTT1Z/nPkdJHgq9XXUbajJZZREw1vZLOyYixOmlwdfoUJs+5imAvA==
-----END CERTIFICATE-----`;

function createFakeSmtpServer({ mode = 'starttls', user = 'mailer@example.test', pass = 'S3cret-pass', authMethods = ['PLAIN', 'LOGIN'] } = {}) {
  const messages = [];
  const tlsOpts = { key: TEST_KEY, cert: TEST_CERT };

  function handle(socket, isSecure) {
    let buf = '';
    let state = 'cmd';
    let data = [];
    let envelope = { from: null, to: [] };
    let authed = false;
    let loginStep = null;
    let loginUser = '';
    const write = s => socket.write(s + '\r\n');
    write('220 fake.smtp.test ESMTP ready');
    const onLine = line => {
      if (state === 'data') {
        if (line === '.') {
          state = 'cmd';
          messages.push({ from: envelope.from, to: envelope.to.slice(), raw: data.join('\r\n'), secure: isSecure, authed });
          data = [];
          envelope = { from: null, to: [] };
          return write('250 2.0.0 Ok: queued as FAKE' + messages.length);
        }
        data.push(line.startsWith('..') ? line.slice(1) : line);
        return;
      }
      if (loginStep === 'user') { loginUser = Buffer.from(line, 'base64').toString(); loginStep = 'pass'; return write('334 UGFzc3dvcmQ6'); }
      if (loginStep === 'pass') {
        loginStep = null;
        const p = Buffer.from(line, 'base64').toString();
        if (loginUser === user && p === pass) { authed = true; return write('235 2.7.0 Authentication successful'); }
        return write('535 5.7.8 Error: authentication failed');
      }
      const [verb] = line.split(' ');
      switch (verb.toUpperCase()) {
        case 'EHLO': {
          const caps = ['250-fake.smtp.test', '250-SIZE 10240000', '250-8BITMIME'];
          if (mode === 'starttls' && !isSecure) caps.push('250-STARTTLS');
          if (isSecure || mode === 'none') caps.push('250-AUTH ' + authMethods.join(' '));
          caps.push('250 SMTPUTF8');
          caps.forEach(write);
          return;
        }
        case 'HELO': return write('250 fake.smtp.test');
        case 'STARTTLS': {
          write('220 2.0.0 Ready to start TLS');
          socket.removeAllListeners('data');
          const secure = new tls.TLSSocket(socket, { isServer: true, ...tlsOpts });
          secure.on('error', () => {});
          handle2(secure);
          return;
        }
        case 'AUTH': {
          const parts = line.split(' ');
          const m = (parts[1] || '').toUpperCase();
          if (m === 'PLAIN' && authMethods.includes('PLAIN')) {
            const dec = Buffer.from(parts[2] || '', 'base64').toString().split('\u0000');
            if (dec[1] === user && dec[2] === pass) { authed = true; return write('235 2.7.0 Authentication successful'); }
            return write('535 5.7.8 Error: authentication failed');
          }
          if (m === 'LOGIN' && authMethods.includes('LOGIN')) { loginStep = 'user'; return write('334 VXNlcm5hbWU6'); }
          return write('504 5.5.4 Unrecognized authentication type');
        }
        case 'MAIL': if (!authed) return write('530 5.7.0 Authentication required'); envelope.from = (/<(.*)>/.exec(line) || [])[1]; return write('250 2.1.0 Ok');
        case 'RCPT': envelope.to.push((/<(.*)>/.exec(line) || [])[1]); return write('250 2.1.5 Ok');
        case 'DATA': state = 'data'; return write('354 End data with <CR><LF>.<CR><LF>');
        case 'QUIT': write('221 2.0.0 Bye'); return socket.end();
        case 'RSET': return write('250 Ok');
        default: return write('502 5.5.2 Error: command not recognized');
      }
    };
    function handle2(secure) {
      isSecure = true;
      buf = '';
      secure.on('data', c => feed(c));
      socket = secure;
    }
    function feed(c) {
      buf += c.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        onLine(line);
      }
    }
    socket.on('data', c => feed(c));
    socket.on('error', () => {});
  }

  const server = mode === 'ssl'
    ? tls.createServer(tlsOpts, s => handle(s, true))
    : net.createServer(s => handle(s, false));
  server.messages = messages;
  server.start = () => new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));
  server.stop = () => new Promise(r => server.close(() => r()));
  return server;
}

module.exports = { createFakeSmtpServer, TEST_CERT };
