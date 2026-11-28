import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 回合 055 的離線實測（brief 055、ADR-0144 第 8 項、ADR-0039）：讀解析時的連線紀錄，數有沒有嘗試連網。
// 「斷網也能成功」不夠，要看到嘗試本身：程式吞掉的連線失敗不會讓解析失敗（白皮書 §5.3）。
//
// * Linux：在沒有網路的 namespace 裡用 `strace -f -e trace=socket,connect,sendto,sendmsg` 記下的紀錄。
// * Windows：只擋評估用 node.exe 複本的防火牆規則加「篩選平台連線」稽核，事件 5156（放行）與 5157（擋下）。
//
// 只輸出數字與位址，不連網。結束碼：0 判完（結果在 JSON 的 verdict）、2 用法或輸入錯了。

export type Verdict = 'pass' | 'review' | 'fail';

export interface Attempt {
  readonly family: 'inet' | 'inet6';
  readonly address: string;
  readonly port: number;
  readonly call: string;
}

export interface StraceSummary {
  /** 對外（不是本機位址）的連線嘗試，含 DNS。 */
  readonly external: readonly Attempt[];
  /** 連到 127.0.0.0/8 或 ::1 的嘗試。DNS 的本機轉送（127.0.0.53）算在 dns 裡。 */
  readonly loopback: readonly Attempt[];
  /** 送往 53 埠的嘗試，不論位址。 */
  readonly dns: readonly Attempt[];
  /** AF_UNIX 的連線路徑，例如 nscd。不算對外，列出來給人看。 */
  readonly unix: readonly string[];
  /** 開過的網路 socket 數（AF_INET、AF_INET6），沒有連線的也算。 */
  readonly inet_sockets: number;
  readonly verdict: Verdict;
}

function isLoopback(family: Attempt['family'], address: string): boolean {
  return family === 'inet' ? address.startsWith('127.') : address === '::1';
}

const INET = /sa_family=AF_INET, sin_port=htons\((\d+)\), sin_addr=inet_addr\("([^"]+)"\)/;
const INET6 = /sa_family=AF_INET6, sin6_port=htons\((\d+)\),[^}]*?inet_pton\(AF_INET6, "([^"]+)"/;
const UNIX = /sa_family=AF_UNIX, sun_path=(@?"[^"]*"|@[^,}]*)/;

/** 讀 strace 的紀錄。行首可以有 pid（`-f`）。 */
export function summarizeStrace(text: string): StraceSummary {
  const external: Attempt[] = [];
  const loopback: Attempt[] = [];
  const dns: Attempt[] = [];
  const unix = new Set<string>();
  let inetSockets = 0;
  for (const line of text.split(/\r?\n/)) {
    const call = /^(?:\[pid\s+\d+\]\s+|\d+\s+)?(socket|connect|sendto|sendmsg)\(/.exec(line)?.[1];
    if (call === undefined) continue;
    if (call === 'socket') {
      if (/^(?:\[pid\s+\d+\]\s+|\d+\s+)?socket\((AF_INET|AF_INET6),/.test(line)) inetSockets += 1;
      continue;
    }
    const unixMatch = UNIX.exec(line);
    if (unixMatch) {
      unix.add(unixMatch[1] ?? '');
      continue;
    }
    const inet = INET.exec(line);
    const inet6 = inet ? null : INET6.exec(line);
    const match = inet ?? inet6;
    if (!match) continue;
    const attempt: Attempt = {
      family: inet ? 'inet' : 'inet6',
      address: match[2] ?? '',
      port: Number(match[1]),
      call,
    };
    if (attempt.port === 53) dns.push(attempt);
    else if (isLoopback(attempt.family, attempt.address)) loopback.push(attempt);
    else external.push(attempt);
  }
  const verdict: Verdict = external.length > 0 || dns.length > 0 ? 'fail' : loopback.length > 0 ? 'review' : 'pass';
  return { external, loopback, dns, unix: [...unix].sort(), inet_sockets: inetSockets, verdict };
}

export interface WindowsEvent {
  readonly id: number;
  readonly application: string;
  readonly direction: string;
  readonly destAddress: string;
  readonly destPort: string;
}

export interface WindowsSummary {
  /** 評估用 node.exe 複本被擋下的連線（5157）。 */
  readonly blocked: readonly WindowsEvent[];
  /** 評估用 node.exe 複本被放行、不是本機位址的連線（5156）。規則擋住全部輸出，有這個就是規則沒生效。 */
  readonly allowed: readonly WindowsEvent[];
  /** 放行的本機迴路連線。Windows 防火牆的規則不管迴路，列出來給人看。 */
  readonly loopback: readonly WindowsEvent[];
  readonly verdict: Verdict;
}

function isWindowsLoopback(address: string): boolean {
  return address.startsWith('127.') || address === '::1';
}

/** 讀 PowerShell 匯出的 5156、5157 事件，只看程式路徑含 `marker` 的。 */
export function summarizeWindows(events: readonly WindowsEvent[], marker: string): WindowsSummary {
  const mine = events.filter(({ application }) => application.toLowerCase().includes(marker.toLowerCase()));
  const blocked = mine.filter(({ id }) => id === 5157);
  const passed = mine.filter(({ id }) => id === 5156);
  const loopback = passed.filter(({ destAddress }) => isWindowsLoopback(destAddress));
  const allowed = passed.filter(({ destAddress }) => !isWindowsLoopback(destAddress));
  const verdict: Verdict = blocked.length > 0 || allowed.length > 0 ? 'fail' : loopback.length > 0 ? 'review' : 'pass';
  return { blocked, allowed, loopback, verdict };
}

function readWindowsEvents(path: string): WindowsEvent[] {
  // PowerShell 的 ConvertTo-Json 可能帶 BOM；一筆時不是陣列。
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '') || '[]');
  return (Array.isArray(parsed) ? parsed : parsed === null ? [] : [parsed]) as WindowsEvent[];
}

function main(args: readonly string[]): number {
  const [command, ...rest] = args;
  try {
    if (command === 'strace' && rest.length > 0) {
      const out = Object.fromEntries(rest.map((path) => [path, summarizeStrace(readFileSync(path, 'utf8'))]));
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
      return 0;
    }
    if (command === 'windows' && rest.length === 2) {
      const summary = summarizeWindows(readWindowsEvents(rest[0] ?? ''), rest[1] ?? '');
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      return 0;
    }
  } catch (error) {
    process.stderr.write(`${String(error)}\n`);
    return 2;
  }
  process.stderr.write(
    'usage: node evals/xberg/offline.ts strace <log>...\n       node evals/xberg/offline.ts windows <events.json> <marker>\n',
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
