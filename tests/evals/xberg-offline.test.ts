import { describe, expect, it } from 'vitest';
import { summarizeStrace, summarizeWindows } from '../../evals/xberg/offline.ts';

// 回合 055 離線實測的判讀（ADR-0144 第 8 項）。紀錄都是合成的。

describe('summarizeStrace', () => {
  it('passes a run that only opened local sockets', () => {
    const log = [
      '4021  socket(AF_UNIX, SOCK_STREAM|SOCK_CLOEXEC|SOCK_NONBLOCK, 0) = 21',
      '4021  connect(21, {sa_family=AF_UNIX, sun_path="/var/run/nscd/socket"}, 110) = -1 ENOENT (No such file or directory)',
      '4021  socket(AF_NETLINK, SOCK_RAW|SOCK_CLOEXEC, NETLINK_ROUTE) = 22',
      '4021  sendto(22, [{nlmsg_len=20, nlmsg_type=RTM_GETADDR}], 20, 0, {sa_family=AF_NETLINK, nl_pid=0, nl_groups=00000000}, 12) = 20',
    ].join('\n');
    expect(summarizeStrace(log)).toEqual({
      external: [],
      loopback: [],
      dns: [],
      unix: ['"/var/run/nscd/socket"'],
      inet_sockets: 0,
      verdict: 'pass',
    });
  });

  it('fails on a DNS query and on a connection to an outside address', () => {
    const log = [
      '[pid  4100] socket(AF_INET, SOCK_DGRAM|SOCK_CLOEXEC|SOCK_NONBLOCK, IPPROTO_IP) = 23',
      '[pid  4100] connect(23, {sa_family=AF_INET, sin_port=htons(53), sin_addr=inet_addr("127.0.0.53")}, 16) = -1 ENETUNREACH (Network is unreachable)',
      '4101  connect(24, {sa_family=AF_INET6, sin6_port=htons(443), sin6_flowinfo=htonl(0), inet_pton(AF_INET6, "2600:9000::1", &sin6_addr), sin6_scope_id=0}, 28 <unfinished ...>',
      '4102  connect(25, {sa_family=AF_INET, sin_port=htons(443), sin_addr=inet_addr("18.164.0.1")}, 16) = -1 ENETUNREACH (Network is unreachable)',
    ].join('\n');
    const summary = summarizeStrace(log);
    expect(summary.verdict).toBe('fail');
    expect(summary.dns).toEqual([{ family: 'inet', address: '127.0.0.53', port: 53, call: 'connect' }]);
    expect(summary.external.map(({ address, port }) => `${address}:${String(port)}`)).toEqual([
      '2600:9000::1:443',
      '18.164.0.1:443',
    ]);
    expect(summary.inet_sockets).toBe(1);
  });

  it('asks a person to look at a loopback connection, such as an OpenTelemetry exporter', () => {
    const log = '4200  connect(26, {sa_family=AF_INET, sin_port=htons(4317), sin_addr=inet_addr("127.0.0.1")}, 16) = -1 ECONNREFUSED';
    const summary = summarizeStrace(log);
    expect(summary.verdict).toBe('review');
    expect(summary.loopback).toEqual([{ family: 'inet', address: '127.0.0.1', port: 4317, call: 'connect' }]);
  });
});

describe('summarizeWindows', () => {
  const event = (id: number, application: string) => ({
    id,
    application,
    direction: '%%14593',
    destAddress: '18.164.0.1',
    destPort: '443',
  });

  it('counts only the copy of node.exe the rule blocks', () => {
    const events = [event(5156, '\\device\\harddiskvolume4\\actions-runner\\bin\\runner.listener.exe')];
    expect(summarizeWindows(events, 'xnode').verdict).toBe('pass');
  });

  it('fails when the copy tried to connect, blocked or not', () => {
    const blocked = summarizeWindows([event(5157, '\\device\\harddiskvolume4\\temp\\xnode\\node.exe')], 'xnode');
    expect(blocked.verdict).toBe('fail');
    expect(blocked.blocked).toHaveLength(1);
    const allowed = summarizeWindows([event(5156, '\\device\\harddiskvolume4\\temp\\XNODE\\node.exe')], 'xnode');
    expect(allowed.allowed).toHaveLength(1);
    expect(allowed.verdict).toBe('fail');
  });

  it('asks a person to look at a loopback connection the firewall does not filter', () => {
    const loopback = { ...event(5156, '\\device\\harddiskvolume4\\temp\\xnode\\node.exe'), destAddress: '127.0.0.1' };
    const summary = summarizeWindows([loopback], 'xnode');
    expect(summary.verdict).toBe('review');
    expect(summary.loopback).toHaveLength(1);
  });
});
