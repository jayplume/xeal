export { xealAbi, passAbi, rendererAbi } from './abi.gen.ts';

/** The parts of a TapeOut processor Xeal reads and calls (TAP-02 §6). */
export const tapeAbi = [
  { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ type: 'string' }] },
  { type: 'function', name: 'nextId', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'TAPEOUT_FEE', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'circuitInfo',
    stateMutability: 'view',
    inputs: [{ name: 'id', type: 'uint256' }],
    outputs: [
      { name: 'nIn', type: 'uint32' },
      { name: 'nOut', type: 'uint32' },
      { name: 'nState', type: 'uint32' },
      { name: 'gateCount', type: 'uint32' },
    ],
  },
  {
    type: 'function',
    name: 'eval',
    stateMutability: 'view',
    inputs: [
      { name: 'id', type: 'uint256' },
      { name: 'inputs', type: 'bytes' },
    ],
    outputs: [{ type: 'bytes' }],
  },
  {
    type: 'function',
    name: 'netlist',
    stateMutability: 'view',
    inputs: [{ name: 'id', type: 'uint256' }],
    outputs: [{ type: 'bytes' }],
  },
  {
    type: 'function',
    name: 'ownerOf',
    stateMutability: 'view',
    inputs: [{ name: 'id', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'tapeout',
    stateMutability: 'payable',
    inputs: [
      { name: 'netlist', type: 'bytes' },
      { name: 'nIn', type: 'uint32' },
      { name: 'nOut', type: 'uint32' },
    ],
    outputs: [{ name: 'id', type: 'uint256' }],
  },
  {
    type: 'event',
    name: 'Transfer',
    inputs: [
      { indexed: true, name: 'from', type: 'address' },
      { indexed: true, name: 'to', type: 'address' },
      { indexed: true, name: 'tokenId', type: 'uint256' },
    ],
  },
] as const;

export const factoryAbi = [
  { type: 'function', name: 'isCPU', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'cpuCount', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'cpuAt', stateMutability: 'view', inputs: [{ type: 'uint256' }], outputs: [{ type: 'address' }] },
] as const;

export const openerAbi = [
  {
    type: 'function',
    name: 'accountOf',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'isOpened',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'uint256' }],
    outputs: [{ type: 'bool' }],
  },
  { type: 'function', name: 'FEE', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'open',
    stateMutability: 'payable',
    inputs: [
      { name: 'circuits', type: 'address' },
      { name: 'tokenId', type: 'uint256' },
    ],
    outputs: [],
  },
] as const;

/** TapeOut DeWEB: the files of a site, kept by a circuit's container (an ERC-6551 account). */
export const siteRegistryAbi = [
  { type: 'function', name: 'CHUNK_MAX', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'putFile',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'container', type: 'address' },
      { name: 'path', type: 'string' },
      { name: 'contentType', type: 'string' },
      { name: 'sha256', type: 'bytes32' },
      { name: 'firstChunk', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'appendChunk',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'container', type: 'address' },
      { name: 'path', type: 'string' },
      { name: 'expectIndex', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'setFallback',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'container', type: 'address' },
      { name: 'path', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'removeFile',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'container', type: 'address' },
      { name: 'path', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'fallbackPath',
    stateMutability: 'view',
    inputs: [{ type: 'address' }],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'pathCount',
    stateMutability: 'view',
    inputs: [{ type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'pathsRange',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }],
    outputs: [{ type: 'string[]' }],
  },
  {
    type: 'function',
    name: 'read',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'string' }],
    outputs: [{ type: 'bytes' }],
  },
  {
    type: 'function',
    name: 'readRange',
    stateMutability: 'view',
    inputs: [
      { name: 'container', type: 'address' },
      { name: 'path', type: 'string' },
      { name: 'offset', type: 'uint256' },
      { name: 'length', type: 'uint256' },
    ],
    outputs: [{ type: 'bytes' }],
  },
  {
    type: 'function',
    name: 'fileInfo',
    stateMutability: 'view',
    inputs: [{ type: 'address' }, { type: 'string' }],
    outputs: [
      { name: 'size', type: 'uint256' },
      { name: 'contentType', type: 'string' },
      { name: 'sha256', type: 'bytes32' },
      { name: 'updatedAt', type: 'uint256' },
      { name: 'chunkCount', type: 'uint256' },
    ],
  },
] as const;

/** TapeOut DeWEB: keeps a site's gateway name live (paid by the month; free on X Layer today). */
export const bindingAbi = [
  { type: 'function', name: 'monthlyFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'bind',
    stateMutability: 'payable',
    inputs: [
      { name: 'name', type: 'string' },
      { name: 'container', type: 'address' },
      { name: 'months', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'isLive',
    stateMutability: 'view',
    inputs: [{ type: 'string' }, { type: 'address' }],
    outputs: [{ type: 'bool' }],
  },
  {
    type: 'function',
    name: 'isContainerLive',
    stateMutability: 'view',
    inputs: [{ type: 'address' }],
    outputs: [{ type: 'bool' }],
  },
  {
    type: 'function',
    name: 'containerPaidUntil',
    stateMutability: 'view',
    inputs: [{ type: 'address' }],
    outputs: [{ type: 'uint256' }],
  },
] as const;
