// The token radar's model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every pre-token protocol the snapshot carries, the watchlist first among them and
// never alone: the watchlist is a floor, so the radar also carries the pre-token protocols below it.
// Protocols whose token already trades are kept apart, in the live set, and shown at the market's own
// value: a radar that mixed the two would rank a protocol by a token it already has.
//
// Implied value follows only from the snapshot's own figures, in four factors:
//
//   peer     = the median mcap/TVL of the token-bearing protocols of the same category, shrunk
//              toward the whole universe's median by peer_shrink / (peer_shrink + peers)
//   size     = (tvl / peer_tvl)^(size_slope - 1): the snapshot's own tokens grow sub-linearly with TVL,
//              so a giant protocol is not credited the small one's multiple, clipped to [size_floor, size_cap]
//   growth   = 1 + clamp(change_7d, growth_floor, growth_cap) / 100 x growth_weight
//   maturity = maturity_floor + min(age_days, maturity_days) / maturity_days x maturity_range
//
//   implied value = tvl_usd x peer x size x growth x maturity
//
// No protocol name is ever special-cased: one function scores every row, and the constants below are
// the whole of the tuning. The page states the model and shows every factor of every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants: the dashboard states them and every factor is computed from them. */
export interface ModelConstants {
  peer_shrink: number;
  peer_ratio_cap: number;
  size_slope: number;
  size_floor: number;
  size_cap: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  peer_shrink: 12,
  peer_ratio_cap: 10,
  size_slope: 0.52,
  size_floor: 0.08,
  size_cap: 2.5,
  multiple_floor: 0.02,
  multiple_cap: 3,
  growth_weight: 0.5,
  growth_floor: -40,
  growth_cap: 80,
  maturity_floor: 0.85,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the README quotes it. */
export const MODEL_VERSION = 'radar-2';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: a pre-token protocol, ranked by implied value. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  implied_value_usd: number;
  readiness: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    size_multiplier: number;
    growth_multiplier: number;
    maturity_multiplier: number;
  };
  farm_steps: string[];
}

/** The dashboard's view of one ranked row: the same figures, farm steps included. */
export interface RadarRow extends Omit<BoardRow, 'farm_steps'> {
  farm_steps: string[];
}

/** A pre-token protocol set aside from the ranking because it represents a token that already trades. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reason: string;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  listed_at: string | null;
}

/** A category's peer evidence: how many of its protocols trade, and at what mcap/TVL. */
export interface PeerStat {
  category: string;
  count: number;
  median_multiple: number;
  multiple: number;
}

/** Everything the dashboard needs: the board, the live set, the peer table and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  summary: {
    protocols: number;
    watchlist: number;
    board: number;
    live: number;
    pre_token: number;
    median_multiple: number;
    median_tvl: number;
  };
  peers: PeerStat[];
  rows: RadarRow[];
  live: LiveRow[];
  set_aside: SetAsideRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
export function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The median of a list of numbers (0 for an empty one). */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all (no market cap, no CoinGecko id, no ticker). */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board ranks: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The categories that are a product of a token that already trades rather than a protocol of its own. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** The words that name a wrapped, staked or staking product of another token. */
const PRODUCT_WORDS = /\b(wrapped|staked|staking)\b/i;

/** The exchanges whose own protocols are products of a business that already trades. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/**
 * Why a pre-token protocol is set aside from the ranking, or null: it is a wrapped, staked or bridged
 * representation of a token that already trades, an exchange's own product, or a versioned pool. The
 * snapshot carries no parentProtocol, so the test is the one the watchlist rule uses on the fields it
 * does carry: category, name and the exchange prefix.
 */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return `${p.category} product of a token that trades`;
  if (PRODUCT_WORDS.test(p.name)) return 'wrapped or staked product of another token';
  const exchange = p.name.match(EXCHANGE_PREFIX);
  if (exchange) return `${exchange[1]}'s own product`;
  if (VERSIONED.test(p.name)) return 'versioned pool of another protocol';
  return null;
}

/** Whether a protocol is a launch candidate: pre-token and not a representation of one that trades. */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  return isPreToken(p) && setAsideReason(p) === null;
}

/** The pre-token protocols set aside from the ranking, largest first, each with its reason. */
export function setAsideRows(snapshot: Snapshot, limit = 40): SetAsideRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && setAsideReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, limit)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, reason: setAsideReason(p)! }));
}

/** The peer evidence per category: every trading protocol's mcap/TVL, capped and shrunk toward the universe's. */
export function peerMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { peers: PeerStat[]; global: number; medianTvl: number } {
  const trading = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratioOf = (p: SnapshotProtocol): number => clamp(p.mcap_usd! / p.tvl_usd, model.multiple_floor, model.peer_ratio_cap);
  const ratios = trading.map(ratioOf);
  const global = clamp(median(ratios), model.multiple_floor, model.multiple_cap);
  const medianTvl = median(trading.map((p) => p.tvl_usd));
  const byCategory = new Map<string, number[]>();
  for (const p of trading) {
    if (p.category === null) continue;
    const list = byCategory.get(p.category) ?? [];
    list.push(ratioOf(p));
    byCategory.set(p.category, list);
  }
  const peers: PeerStat[] = [...byCategory.entries()]
    .map(([category, list]) => {
      const med = median(list);
      const weight = list.length / (list.length + model.peer_shrink);
      const multiple = clamp(med * weight + global * (1 - weight), model.multiple_floor, model.multiple_cap);
      return { category, count: list.length, median_multiple: round4(med), multiple: round4(multiple) };
    })
    .sort((a, b) => b.count - a.count || (a.category < b.category ? -1 : 1));
  return { peers, global, medianTvl };
}

/** One protocol's score: the implied value and every factor it came from. */
export interface Scored {
  implied: number;
  readiness: number;
  age: number | null;
  peerMultiple: number;
  peerCount: number;
  sizeMultiplier: number;
  growthMultiplier: number;
  maturityMultiplier: number;
}

/** How many of a category's protocols already trade: a pre-token one among many is later to launch. */
function tokenisationRate(snapshot: Snapshot, category: string | null): number {
  if (category === null) return 0.5;
  let total = 0;
  let withToken = 0;
  for (const p of snapshot.protocols) {
    if (p.category !== category) continue;
    total += 1;
    if (p.mcap_usd !== null) withToken += 1;
  }
  return total === 0 ? 0.5 : withToken / total;
}

/** The score of one protocol under `model`, given the peer table and the universe's medians. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  peers: { peers: PeerStat[]; global: number; medianTvl: number },
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): Scored {
  const age = ageDays(asOf, p.listed_at);
  const peer = peers.peers.find((s) => s.category === p.category);
  const peerMultiple = peer?.multiple ?? peers.global;
  const peerCount = peer?.count ?? 0;
  const referenceTvl = peers.medianTvl > 0 ? peers.medianTvl : 1;
  const sizeMultiplier = clamp(Math.pow(Math.max(p.tvl_usd, 1) / referenceTvl, model.size_slope - 1), model.size_floor, model.size_cap);
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMultiplier = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMultiplier = model.maturity_floor + (clamp(ageForModel, 0, model.maturity_days) / model.maturity_days) * model.maturity_range;
  const raw = p.tvl_usd * peerMultiple * sizeMultiplier * growthMultiplier * maturityMultiplier;
  const implied = Math.max(1, Math.min(100_000_000_000_000, Math.round(raw)));

  const ageScore = clamp(ageForModel / model.maturity_days, 0, 1);
  const tvlScore = clamp(Math.log10(Math.max(p.tvl_usd, 1) / 1_000_000) / 3, 0, 1);
  const growthScore = clamp((growthPct + 20) / 40, 0, 1);
  const lateScore = tokenisationRate(snapshot, p.category);
  const readiness = Math.round(100 * (0.3 * ageScore + 0.25 * tvlScore + 0.2 * growthScore + 0.25 * lateScore));

  return { implied, readiness, age, peerMultiple, peerCount, sizeMultiplier, growthMultiplier, maturityMultiplier };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peerSet = peerMultiples(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const rankable = snapshot.protocols.filter(isLaunchCandidate);
  const scored = rankable.map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, peerSet, snapshot, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((row, i) => ({
    rank: i + 1,
    slug: row.p.slug,
    name: row.p.name,
    category: row.p.category,
    chains: row.p.chains,
    tvl_usd: row.p.tvl_usd,
    change_7d: row.p.change_7d,
    listed_at: row.p.listed_at,
    age_days: row.s.age,
    token_status: 'pre-token' as const,
    on_watchlist: watch.has(row.p.slug),
    implied_value_usd: row.s.implied,
    readiness: row.s.readiness,
    model: {
      peer_multiple: round4(row.s.peerMultiple),
      peer_count: row.s.peerCount,
      size_multiplier: round4(row.s.sizeMultiplier),
      growth_multiplier: round4(row.s.growthMultiplier),
      maturity_multiplier: round4(row.s.maturityMultiplier),
    },
    farm_steps: farmPlan(row.p, row.s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: a younger protocol gets a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a third of it against the supply and repay a little each week.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity manager')) return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} and swap once a week inside it.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token it gives you.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one position in a market you can read every day.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep its shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the receipt.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, from the protocol's own
 * record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const spread = p.chains.length > 1 ? ` (the same account works on ${p.chains.slice(0, 3).join(', ')})` : '';
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: `${actionFor(p, capital, chain)}${spread}`,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and keep the receipt of each.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity lands in more than one snapshot of the protocol.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot, limit = 24): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, limit)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const setAside = setAsideRows(snapshot);
  const peerSet = peerMultiples(snapshot, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    summary: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      live: live.length,
      pre_token: snapshot.protocols.filter(isPreToken).length,
      median_multiple: round4(peerSet.global),
      median_tvl: Math.round(peerSet.medianTvl),
    },
    peers: peerSet.peers.slice(0, 24),
    rows: board.map((row) => ({ ...row })),
    live,
    set_aside: setAside,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** The snapshot's protocol by slug, for the dashboard's detail lookup. */
export function protocolIndex(snapshot: Snapshot): Map<string, SnapshotProtocol> {
  return bySlug(snapshot.protocols);
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
