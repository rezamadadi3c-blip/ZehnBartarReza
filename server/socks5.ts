import net from 'node:net';
import tls from 'node:tls';
import type { TorProxyStatus } from '../shared/types.js';

export interface Socks5FetchOptions {
  proxyHost?: string;
  proxyPort?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface Socks5HttpResponse {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
}

function probeSinglePort(
  host: string,
  port: number,
  timeoutMs: number
): Promise<{ ok: boolean; latencyMs: number | null; error?: string }> {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (res: { ok: boolean; latencyMs: number | null; error?: string }) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(res);
    };

    socket.setTimeout(timeoutMs);
    socket.once('timeout', () =>
      finish({ ok: false, latencyMs: null, error: 'TIMEOUT' })
    );
    socket.once('error', (err) =>
      finish({ ok: false, latencyMs: null, error: err.message })
    );

    socket.connect(port, host, () => {
      // RFC 1928 SOCKS5 greeting: VER=5, NMETHODS=1, METHODS=[0x00 NO_AUTH]
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });

    socket.once('data', (chunk: Buffer) => {
      if (chunk.length >= 2 && chunk[0] === 0x05 && chunk[1] === 0x00) {
        finish({ ok: true, latencyMs: Math.max(1, Date.now() - started) });
      } else {
        finish({
          ok: false,
          latencyMs: null,
          error: `INVALID_SOCKS5_HANDSHAKE_${chunk.toString('hex')}`,
        });
      }
    });
  });
}

export async function probeTorSocks5(
  host = '127.0.0.1',
  port = 9050,
  timeoutMs = 1200
): Promise<TorProxyStatus> {
  const primary = await probeSinglePort(host, port, timeoutMs);
  if (primary.ok) {
    return {
      daemonReachable: true,
      host,
      port,
      protocol: 'SOCKS5',
      latencyMs: primary.latencyMs,
      statusMessage: `متصل به پروکسی محلی Tor (${host}:${port} • پینگ ${primary.latencyMs}ms)`,
    };
  }

  // Fallback check on Tor Browser's default SOCKS5 port (9150) when default 9050 was requested
  if (port === 9050) {
    const fallback9150 = await probeSinglePort(host, 9150, timeoutMs);
    if (fallback9150.ok) {
      return {
        daemonReachable: true,
        host,
        port: 9150,
        protocol: 'SOCKS5',
        latencyMs: fallback9150.latencyMs,
        statusMessage: `متصل به Tor Browser محلی (${host}:9150 • پینگ ${fallback9150.latencyMs}ms)`,
      };
    }
  }

  return {
    daemonReachable: false,
    host,
    port,
    protocol: 'SOCKS5',
    latencyMs: null,
    statusMessage: `سرویس Tor محلی روی ${host}:${port} فعال نیست (${primary.error || 'ECONNREFUSED'}) — برای مسیریابی .onion ابتدا Tor یا Tor Browser را اجرا کنید.`,
  };
}

function decodeChunkedBody(raw: Buffer): string {
  let offset = 0;
  const parts: Buffer[] = [];
  while (offset < raw.length) {
    const lineEnd = raw.indexOf('\r\n', offset);
    if (lineEnd === -1) break;
    const sizeHex = raw
      .subarray(offset, lineEnd)
      .toString('ascii')
      .split(';')[0]
      .trim();
    const chunkSize = parseInt(sizeHex, 16);
    if (!Number.isFinite(chunkSize) || chunkSize <= 0) break;
    const dataStart = lineEnd + 2;
    const dataEnd = Math.min(raw.length, dataStart + chunkSize);
    parts.push(raw.subarray(dataStart, dataEnd));
    offset = dataEnd + 2;
  }
  return parts.length > 0
    ? Buffer.concat(parts).toString('utf8')
    : raw.toString('utf8');
}

export async function fetchViaSocks5(
  targetUrl: string,
  options: Socks5FetchOptions = {}
): Promise<Socks5HttpResponse> {
  const parsed = new URL(targetUrl);
  const isHttps = parsed.protocol === 'https:';
  const targetHost = parsed.hostname;
  const targetPort = parsed.port
    ? Number(parsed.port)
    : isHttps
    ? 443
    : 80;
  const proxyHost = options.proxyHost || '127.0.0.1';
  const proxyPort = options.proxyPort || 9050;
  const timeoutMs = options.timeoutMs || 8000;

  const rawTunnel = await new Promise<net.Socket>((resolve, reject) => {
    const socket = new net.Socket();
    let stage: 'greeting' | 'connect' | 'done' = 'greeting';
    let acc = Buffer.alloc(0);

    const fail = (err: Error) => {
      socket.destroy();
      reject(err);
    };

    socket.setTimeout(timeoutMs);
    socket.once('timeout', () => fail(new Error('SOCKS5_TIMEOUT')));
    socket.once('error', fail);

    socket.connect(proxyPort, proxyHost, () => {
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });

    const onData = (chunk: Buffer) => {
      acc = Buffer.concat([acc, chunk]);

      if (stage === 'greeting') {
        if (acc.length < 2) return;
        if (acc[0] !== 0x05 || acc[1] !== 0x00) {
          fail(new Error(`SOCKS5_AUTH_REJECTED_${acc.subarray(0, 2).toString('hex')}`));
          return;
        }
        acc = acc.subarray(2);
        stage = 'connect';

        // ATYP=0x03 (DOMAINNAME) prevents local DNS leaks for .onion hosts
        const hostBytes = Buffer.from(targetHost, 'utf8');
        const req = Buffer.alloc(4 + 1 + hostBytes.length + 2);
        req[0] = 0x05; // VER
        req[1] = 0x01; // CMD = CONNECT
        req[2] = 0x00; // RSV
        req[3] = 0x03; // ATYP = DOMAINNAME
        req[4] = hostBytes.length;
        hostBytes.copy(req, 5);
        req.writeUInt16BE(targetPort, 5 + hostBytes.length);
        socket.write(req);
      }

      if (stage === 'connect') {
        if (acc.length < 4) return;
        if (acc[0] !== 0x05 || acc[1] !== 0x00) {
          fail(new Error(`SOCKS5_CONNECT_FAILED_CODE_${acc[1]}`));
          return;
        }
        const atyp = acc[3];
        let replyLen = 0;
        if (atyp === 0x01) {
          replyLen = 4 + 4 + 2; // IPv4
        } else if (atyp === 0x04) {
          replyLen = 4 + 16 + 2; // IPv6
        } else if (atyp === 0x03) {
          if (acc.length < 5) return;
          replyLen = 4 + 1 + acc[4] + 2;
        } else {
          fail(new Error(`SOCKS5_UNKNOWN_ATYP_${atyp}`));
          return;
        }
        if (acc.length < replyLen) return;

        stage = 'done';
        socket.off('data', onData);
        resolve(socket);
      }
    };

    socket.on('data', onData);
  });

  const stream: net.Socket | tls.TLSSocket = isHttps
    ? await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect(
          {
            socket: rawTunnel,
            servername: targetHost,
          },
          () => resolve(tlsSock)
        );
        tlsSock.setTimeout(timeoutMs);
        tlsSock.once('timeout', () => {
          tlsSock.destroy();
          reject(new Error('SOCKS5_TLS_TIMEOUT'));
        });
        tlsSock.once('error', reject);
      })
    : rawTunnel;

  return new Promise<Socks5HttpResponse>((resolve, reject) => {
    const pathAndQuery = `${parsed.pathname || '/'}${parsed.search || ''}`;
    const hdrs: Record<string, string> = {
      Host: parsed.host,
      'User-Agent': 'ZehnBartarReza-ResearchAgent/3.0',
      Accept: 'application/json, text/html, text/plain;q=0.9, */*;q=0.8',
      Connection: 'close',
      ...(options.headers || {}),
    };
    const rawReq =
      `GET ${pathAndQuery} HTTP/1.1\r\n` +
      Object.entries(hdrs)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n') +
      '\r\n\r\n';

    const chunks: Buffer[] = [];
    stream.on('data', (c: Buffer) => chunks.push(c));
    stream.once('error', (err) => {
      stream.destroy();
      reject(err);
    });
    stream.once('end', () => {
      const full = Buffer.concat(chunks);
      const sepIdx = full.indexOf('\r\n\r\n');
      if (sepIdx === -1) {
        resolve({ status: 200, headers: {}, bodyText: full.toString('utf8') });
        return;
      }
      const headerBlock = full.subarray(0, sepIdx).toString('utf8');
      const bodyBuf = full.subarray(sepIdx + 4);
      const lines = headerBlock.split('\r\n');
      const statusMatch = lines[0]?.match(/HTTP\/\d\.\d\s+(\d+)/);
      const status = statusMatch ? Number(statusMatch[1]) : 200;
      const respHeaders: Record<string, string> = {};
      for (const line of lines.slice(1)) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          respHeaders[line.slice(0, idx).trim().toLowerCase()] = line
            .slice(idx + 1)
            .trim();
        }
      }
      const bodyText =
        respHeaders['transfer-encoding']?.toLowerCase() === 'chunked'
          ? decodeChunkedBody(bodyBuf)
          : bodyBuf.toString('utf8');
      resolve({ status, headers: respHeaders, bodyText });
    });

    stream.write(rawReq);
  });
}
