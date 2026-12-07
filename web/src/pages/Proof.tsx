import { Link } from 'react-router-dom';
import { formatEther } from 'viem';
import { Addr, Ext, PageHead } from '../components/ui.tsx';
import { isLocal } from '../components/Layout.tsx';
import { factoryAbi, tapeAbi, xealAbi } from '../lib/chain/abi.ts';
import { publicClient } from '../lib/chain/client.ts';
import { deployment, explorerAddress, ONCHAIN_COPY, REPO_URL, TAPEOUT } from '../lib/chain/config.ts';
import { newestCircuit, shippedRules, siteStatus, tapeoutFee, type SiteStatus } from '../lib/chain/reads.ts';
import { fmtInt, formatOKB, short, trimDecimals } from '../lib/format.ts';
import { useAsync, useBlock } from '../lib/hooks.ts';

/** Gas measured on X Layer state (fork tests and the live relayer), Dec 2026. */
const MEASURED: [string, number][] = [
  ['Create an event with three doors', 204_014],
  ['Buy a pass', 311_886],
  ['Issue a free pass', 244_529],
  ['First check-in at a door (records the entry)', 503_107],
  ['Later check-ins', 381_359],
  ['Ask an 11-gate rule on its own (eval)', 376_946],
];


export default function Proof() {
  const block = useBlock();
  const rules = shippedRules();
  const chain = useAsync(
    async () => {
      if (!deployment) return null;
      const [owner, fee, treasury, cpuName, tapeFee, newest, infos, cpus] = await Promise.all([
        publicClient.readContract({ address: deployment.xeal, abi: xealAbi, functionName: 'owner' }),
        publicClient.readContract({ address: deployment.xeal, abi: xealAbi, functionName: 'protocolFeeBps' }),
        publicClient.readContract({ address: deployment.xeal, abi: xealAbi, functionName: 'treasury' }),
        publicClient.readContract({ address: TAPEOUT.cpu0, abi: tapeAbi, functionName: 'name' }),
        tapeoutFee(),
        newestCircuit(),
        Promise.all(rules.map((r) => publicClient.readContract({ address: TAPEOUT.cpu0, abi: tapeAbi, functionName: 'circuitInfo', args: [r.id] }))),
        publicClient.readContract({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'cpuCount' }).catch(() => null),
      ]);
      return { owner, fee, treasury, cpuName, tapeFee, newest, infos, cpus };
    },
    [],
    { enabled: !!deployment },
  );
  const site = useAsync(siteStatus, [], { enabled: !!deployment });
  const gwei = block?.gasPrice ?? 20_000_001n;
  const d = chain.data;

  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead title="Check it yourself">
        Everything Xeal claims can be read on {isLocal ? 'X Layer (here, a local fork of it)' : 'X Layer'}. These are the contracts,
        the circuits and the numbers, with links to each.
      </PageHead>

      <Section
        title="The contracts"
        text={
          deployment
            ? "Verified source, no proxies, no upgrade path. The owner can change the fee for new events (capped at 5%) and pause new sales; never a door, a rule or anyone's refund."
            : 'Not on X Layer mainnet yet: the launch needs about 0.015 OKB. The source and its tests are in the repository, and the TapeOut contracts below are live.'
        }
      >
        <Rows
          rows={[
            ['Xeal: events, doors, money', deployment?.xeal, true],
            ['Xeal Pass: the pass NFTs', deployment?.passes, true],
            ['Renderer: pass art, drawn on chain', deployment?.renderer, true],
            ['Owner (a wallet)', d?.owner],
            ['Treasury (a wallet)', d?.treasury],
          ]}
        />
        {d && <p className="text-sm text-fog mt-4">Protocol fee for new events: {Number(d.fee) / 100}%. Fixed per event when it is created.</p>}
      </Section>

      <Section title="TapeOut on X Layer" text="Xeal does not run its own logic at the door. It asks a TapeOut processor to evaluate the door's circuit, and only accepts processors listed by TapeOut's factory.">
        <Rows
          rows={[
            ['Processor factory', TAPEOUT.factory],
            ['Processor 0', TAPEOUT.cpu0],
            ['Container opener (DeWEB)', TAPEOUT.opener],
          ]}
        />
        <p className="text-sm text-fog mt-4">
          NAND cell: <Link className="link" to={`/circuit/${TAPEOUT.cpu0}/${TAPEOUT.nandCell}`}>circuit {TAPEOUT.nandCell.toString()}</Link>.
          {d && ` Tape-out fee: ${formatOKB(d.tapeFee)}. Newest circuit on processor 0: ${d.newest}.`}
        </p>
        {d && (
          <p className="text-sm text-fog mt-2 max-w-3xl">
            Processor 0 is the first {d.cpus !== null ? `of the ${fmtInt(d.cpus)} processors` : 'processor'} TapeOut's factory lists and the
            one TapeKit's kernel config names. Its creator named it "{d.cpuName}" on chain. Its beacon has had no owner since 22 October
            2026, so the way it evaluates a circuit can no longer change.
          </p>
        )}
      </Section>

      <Section
        title="Where this app lives"
        text={
          deployment
            ? "Apart from the optional gas helper of the Judges' Door, Xeal has no server. Every file of this app is also stored on X Layer, inside the container of the circuit that guards the Judges' Door's front door. A TapeOut gateway serves it only after checking each file against its fingerprint on chain."
            : "Apart from the optional gas helper of the Judges' Door, Xeal has no server. Once launched, every file of this app is also stored on X Layer, inside the container of the circuit that guards the Judges' Door's front door, and a TapeOut gateway serves it only after checking each file against its fingerprint on chain."
        }
      >
        <Site s={site.data} loading={site.loading && !site.data} />
      </Section>

      <Section
        title="The seven door rules"
        text={
          rules.length
            ? 'Each was taped out once by the Xeal deployer and is shared by every event. Open one and run all 256 cases through it on X Layer.'
            : 'Not taped out yet: the launch tapes out each rule once on processor 0, and every event shares them. Until then, write a rule, or open any TapeOut circuit as a rule and run all 256 cases through it on X Layer.'
        }
      >
        {rules.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[0.95rem]">
            <thead className="text-left text-sm text-fog">
              <tr>
                <th className="py-2 pr-4 font-semibold">Rule</th>
                <th className="py-2 pr-4 font-semibold">Circuit</th>
                <th className="py-2 pr-4 font-semibold">Gates on chain</th>
                <th className="py-2 pr-4 font-semibold">Admits</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r, i) => (
                <tr key={r.policy.slug} className="border-t-2 border-rail">
                  <td className="py-3 pr-4 font-semibold">{r.policy.name}</td>
                  <td className="py-3 pr-4">
                    <Link className="link t-num" to={`/circuit/${TAPEOUT.cpu0}/${r.id}`}>
                      {r.id.toString()}
                    </Link>
                  </td>
                  <td className="py-3 pr-4 t-num">{d ? fmtInt(d.infos[i][3]) : '…'}</td>
                  <td className="py-3 pr-4 t-num">{countOnes(BigInt(r.policy.table))} of 256 cases</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </Section>

      <Section title="What it costs" text={`Gas measured on X Layer state, priced at the live gas price of ${trimDecimals(formatEther(gwei * 1_000_000_000n), 4)} gwei.`}>
        <div className="overflow-x-auto">
          <table className="w-full text-[0.95rem]">
            <tbody>
              {MEASURED.map(([k, gas]) => (
                <tr key={k} className="border-t-2 border-rail">
                  <td className="py-3 pr-4">{k}</td>
                  <td className="py-3 pr-4 t-num text-fog text-right">{fmtInt(gas)} gas</td>
                  <td className="py-3 t-num text-right font-semibold">{formatOKB(BigInt(gas) * gwei, 7)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-fog mt-4">
          A door that says no sends nothing: a scanner asks first with a free call, and only an admitted pass becomes a transaction.
        </p>
      </Section>

      <Section title="How it was tested" text="Contract tests run in Foundry; the fork tests run against X Layer mainnet state with the real TapeOut processor.">
        <ul className="grid md:grid-cols-2 gap-x-10 gap-y-4">
          {[
            ['49 contract tests', '47 unit tests (sales, limits, stablecoins, invites, refunds and batch refunds that reach smart-account wallets and skip frozen ones, resale, staff, windows, rules and doors frozen once passes are out, revocation, delegation, replay, owner limits) and 2 on live X Layer state.'],
            ['Fuzzed against the truth table', 'For random facts, the door’s verdict always equals the rule’s truth table: no fact is skipped or misread.'],
            ['Fail closed', 'If a circuit reverts or runs out of gas, the door says no. It never admits by accident.'],
            ['Real circuits, real chain state', 'A rule was taped out on processor 0 in a fork of X Layer mainnet and all 256 cases were checked through eval.'],
          ].map(([h, p]) => (
            <li key={h}>
              <p className="t-sub text-lg">{h}</p>
              <p className="text-fog mt-1 text-[0.95rem]">{p}</p>
            </li>
          ))}
        </ul>
        {REPO_URL && (
          <p className="mt-6 text-sm">
            <Ext href={REPO_URL}>Read the source code</Ext>
          </p>
        )}
      </Section>
      {block && <p className="text-sm text-fog mt-10">Read at block {fmtInt(block.number)}.</p>}
    </div>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="mt-14 first:mt-0 grid lg:grid-cols-[20rem_1fr] gap-8 border-t-2 border-rail pt-8">
      <div>
        <h2 className="t-head text-[1.8rem]">{title}</h2>
        <p className="text-fog mt-3 text-[0.95rem] leading-relaxed">{text}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** [label, address, has verified source code] */
function Rows({ rows }: { rows: [string, string | undefined, boolean?][] }) {
  return (
    <dl className="grid gap-0">
      {rows.map(([k, a, code]) => (
        <div key={k} className="grid sm:grid-cols-[1fr_auto] gap-2 py-3 border-b-2 border-rail items-center">
          <dt>{k}</dt>
          <dd className="flex items-center gap-4">
            <Addr a={a} n={6} />
            {code && a && (
              <a className="text-sm text-fog hover:text-chalk" href={`https://repo.sourcify.dev/${deployment?.chainId ?? 196}/${a}`} target="_blank" rel="noreferrer">
                Source
              </a>
            )}
            {a && (
              <a className="text-sm text-fog hover:text-chalk" href={explorerAddress(a)} target="_blank" rel="noreferrer">
                Explorer
              </a>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Site({ s, loading }: { s: SiteStatus | null | undefined; loading: boolean }) {
  if (loading) return <p className="text-fog">Reading the site's container on X Layer…</p>;
  if (!s) return <p className="text-fog">The on-chain copy is published together with the mainnet contracts.</p>;
  const stage = !s.opened
    ? 'Not stored yet: the container opens when the site is first published.'
    : s.files === 0
      ? 'The container is open, and the files are on their way.'
      : !s.live
        ? 'The files are stored. The gateway name is not bound yet.'
        : null;
  return (
    <>
      <dl className="grid gap-0">
        <Row k="Gateway name">
          <span className="t-mono">{s.name}</span>
        </Row>
        <Row k={`Container of circuit ${s.circuit} (an ERC-6551 account)`}>
          <Addr a={s.container} n={6} />
        </Row>
        <Row k="Files stored on chain">
          <span className="t-num">{fmtInt(s.files)}</span>
        </Row>
        {s.fallback && (
          <Row k="Page for any other path">
            <span className="t-mono">{s.fallback}</span>
          </Row>
        )}
        {s.index && (
          <Row k="Fingerprint of index.html (SHA-256)">
            <span className="t-mono" title={s.index.sha256}>
              {short(s.index.sha256, 8)}
            </span>
          </Row>
        )}
      </dl>
      <p className="text-sm mt-4">
        {stage ? (
          <span className="text-fog">{stage}</span>
        ) : ONCHAIN_COPY ? (
          <>
            <span className="text-fog">You are reading the on-chain copy now. The gateway lists every file it checked on its </span>
            <a className="link" href="/.tape/status">
              status page
            </a>
            <span className="text-fog">.</span>
          </>
        ) : (
          <Ext href={`${s.url}/`}>Open the copy served from X Layer</Ext>
        )}
      </p>
    </>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid sm:grid-cols-[1fr_auto] gap-2 py-3 border-b-2 border-rail items-center">
      <dt>{k}</dt>
      <dd className="flex items-center gap-2 flex-wrap">{children}</dd>
    </div>
  );
}

function countOnes(t: bigint): number {
  let n = 0;
  for (let v = t; v; v &= v - 1n) n++;
  return n;
}
