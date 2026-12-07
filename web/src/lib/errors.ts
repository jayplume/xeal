import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from 'viem';
import { FACTS } from './rules/facts.ts';

/** Every revert Xeal can raise, said plainly. */
const MESSAGES: Record<string, string> = {
  UnknownEvent: 'There is no event with that number.',
  UnknownPass: 'There is no pass with that number.',
  UnknownGate: 'This event has no door with that number.',
  NotOrganizer: 'Only the organizer of this event can do that.',
  BadName: 'The name must be 1 to 64 characters.',
  BadTimes: 'Check the times: the end must be after the start, and in the future.',
  BadRule:
    'That circuit cannot be a door rule. It must be a TapeOut circuit with 8 inputs, at least 1 output, no memory and at most 160 gates.',
  BadQuantity: 'Choose between 1 and 10 passes.',
  TooManyGates: 'An event can have at most 8 doors.',
  TooLarge: 'That text is too long.',
  GateLocked: 'This door is already open, so its rule is locked. You can still close the door.',
  CurrencyNotAllowed: 'That currency is not accepted.',
  Paused: 'New events and sales are paused. Doors and refunds still work.',
  NotForSale: 'This tier is not for sale.',
  SaleClosed: 'Sales for this event have closed.',
  SoldOut: 'Sold out.',
  WalletLimit: 'This wallet already has the most passes allowed for this event.',
  WrongPayment: 'The payment amount does not match the price.',
  InviteUsed: 'This invite has already been used.',
  InviteExpired: 'This invite has expired.',
  InviteNotForYou: 'This invite was made for a different wallet.',
  BadSignature: 'The signature does not check out.',
  ScanExpired: 'This scan took too long. Scan the code again.',
  ScanReplayed: 'This scan was already submitted.',
  UsedUp: 'This pass has used every entry this door allows.',
  EventIsCancelled: 'This event was cancelled.',
  EventNotCancelled: 'Refunds open only if the event is cancelled or the pass is revoked with a refund.',
  EventNotOver: 'Revenue unlocks when the event ends.',
  EventOver: 'The event has already ended.',
  NothingToRefund: 'There is nothing to refund on this pass.',
  NotHost: 'You must hold that circuit to hand the event to it.',
  FeeTooHigh: 'Fee too high.',
  ZeroAddress: 'An address is missing.',
  TransferFailed: 'The payment could not be sent.',
  Soulbound: 'This pass cannot be transferred: the event does not allow resale.',
};

export function missingFacts(bits: number, need: number[] = [0, 1, 2, 3, 4]): string[] {
  return need.filter((b) => !((bits >> b) & 1)).map((b) => FACTS[b].label);
}

export function explain(e: unknown): string {
  const code = (e as { code?: number })?.code;
  if (code === 4001) return 'You closed the request in your wallet. Nothing was sent.';
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return 'You closed the request in your wallet. Nothing was sent.';
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) {
      const name = revert.data?.errorName ?? '';
      if (name === 'Denied') return 'The door said no.';
      if (MESSAGES[name]) return MESSAGES[name];
      if (revert.reason) return revert.reason;
    }
    if (/insufficient funds/i.test(e.message)) return 'This wallet does not have enough OKB for the payment and gas.';
    if (/fetch|network|timeout|took too long/i.test(e.message)) return 'X Layer did not answer in time. Try again.';
    return e.shortMessage;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}
