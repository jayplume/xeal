import { useCallback, useState } from 'react';
import type { ContractFunctionArgs, ContractFunctionName, Hex, TransactionReceipt } from 'viem';
import { explain } from '../errors.ts';
import { xealAbi } from './abi.ts';
import { publicClient } from './client.ts';
import { xealAddress } from './reads.ts';
import { WalletClosed, type AnyWallet } from './wallet.tsx';

type XealWrite = ContractFunctionName<typeof xealAbi, 'nonpayable' | 'payable'>;

/** Simulate first (so a revert is explained before the wallet opens), then send. */
export async function writeXeal<F extends XealWrite>(
  wallet: AnyWallet,
  functionName: F,
  args: ContractFunctionArgs<typeof xealAbi, 'nonpayable' | 'payable', F>,
  value?: bigint,
): Promise<{ hash: Hex; result: unknown }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sim = (await publicClient.simulateContract({
    account: wallet.account,
    address: xealAddress(),
    abi: xealAbi,
    functionName,
    args,
    value,
  } as any)) as { request: unknown; result: unknown };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = await wallet.writeContract(sim.request as any);
  return { hash, result: sim.result };
}

export type TxPhase = 'idle' | 'wallet' | 'pending' | 'done' | 'error';

export interface TxState {
  phase: TxPhase;
  hash?: Hex;
  receipt?: TransactionReceipt;
  error?: string;
}

/** Track one transaction from the wallet prompt to its block. */
export function useTx() {
  const [state, setState] = useState<TxState>({ phase: 'idle' });
  const run = useCallback(async (send: () => Promise<Hex>): Promise<TransactionReceipt | null> => {
    setState({ phase: 'wallet' });
    try {
      const hash = await send();
      setState({ phase: 'pending', hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 1000 });
      if (receipt.status !== 'success') throw new Error('The transaction was reverted on X Layer.');
      setState({ phase: 'done', hash, receipt });
      return receipt;
    } catch (e) {
      if (e instanceof WalletClosed) {
        setState({ phase: 'idle' });
        return null;
      }
      setState((s) => ({ phase: 'error', hash: s.hash, error: explain(e) }));
      return null;
    }
  }, []);
  const reset = useCallback(() => setState({ phase: 'idle' }), []);
  return [state, run, reset] as const;
}
