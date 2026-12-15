# Deploying SignerApp's contracts on Gnosis (H4, H5) and checking the old ones (H1, H3)

Human steps of `docs/RESTORE-SPEC.md` §10.1. Nothing here is done from the browser: the app's
"Deploy" buttons only show these steps. Gates: G-CONTRACTS, G-CONFIG, G-LEGACY
(`docs/SECURITY-GATES.md`).

All `forge`, `cast` and `node script/...` commands run from `signerapp/contracts/` unless stated.
Foundry ≥ 1.0 (`foundryup`, H0). Sources: `contracts/src/`, script: `contracts/script/Deploy.s.sol`.

## 1. What gets deployed

`script/Deploy.s.sol` (contract `Deploy`) deploys four contracts in one run, on chain 100:

| Contract | Constructor arguments (as `Deploy.s.sol` passes them) | Owner |
|---|---|---|
| `DataSpaceRegistry` | `initialOwner = OWNER` | `OWNER` (Ownable2Step) |
| `DataSpaceDao` | `name = DAO_NAME` ("EMPOWER-X DAO"), `symbol = DAO_SYMBOL` ("EMPX-DAO"), `registry = <DataSpaceRegistry>`, `initialOwner = OWNER`, `mintAmount = DAO_MINT_AMOUNT` (1), `minDuration = DAO_MIN_DURATION` (10 s), `maxDuration = DAO_MAX_DURATION` (31 536 000 s = 365 days), `quorumBps = DAO_QUORUM_BPS` (0), `minDecisionDuration = DAO_MIN_DECISION_DURATION` (86 400 s = 1 day) | `OWNER` (Ownable2Step) |
| `GaiaXCredentialRegistry` | none (Josep's contract, with caps) | none |
| `GaiaXDataRegistry` | none (Josep's contract, with caps) | none |

Values in brackets are the defaults when the environment variable is not set. `minDuration` 10 s is
Josep's poll minimum (J7); Admission and Removal votes last at least `minDecisionDuration` (J8).

Not deployed: Josep's `CredentialsStorage`, already live at
`0x0289b43Ca55247BE0DB4205F0dF20EE628357617` (section 7).

`OWNER` must be the governance Safe (J9). The owner is set in the constructor, so there is no
`acceptOwnership` step. The deployer account only pays gas and holds no role afterwards.

Compiler settings (`foundry.toml`): solc 0.8.24, optimizer on, 200 runs, EVM `cancun`.

## 2. Before deploying

1. Josep has answered J9 (who is the Safe, who is the Space authority and its did:web) or the defaults
   apply (H2).
2. Build and test:
   ```sh
   forge build && forge test -vvv && forge coverage --report summary
   ```
3. Environment (`foundry.toml` reads these names):
   ```sh
   export GNOSIS_RPC_URL=<a Gnosis RPC URL>          # [rpc_endpoints] gnosis
   export GNOSISSCAN_API_KEY=<explorer API key>      # [etherscan] gnosis (chain 100), for --verify
   export OWNER=<Safe address, checksummed>
   export DEPLOYER=<address of the hardware-wallet account that pays gas>
   ```
   The deployer needs some xDAI for four contract creations.
4. Dry run (simulation only, nothing is sent; needs no hardware wallet):
   ```sh
   forge script script/Deploy.s.sol --rpc-url gnosis --sender "$DEPLOYER"
   ```
   The script writes `deployments/100.json` even in a dry run, with the addresses the simulation
   computed. The real run overwrites it.
5. Optional rehearsal on Chiado (chain 10200): set `CHIADO_RPC_URL`, use `--rpc-url chiado` in the
   commands below, and a test Safe as `OWNER`. The app shows Chiado only if `config.d/chains.json`
   has a chain 10200 entry (D31).

## 3. Deploy (H4)

With a Ledger:

```sh
forge script script/Deploy.s.sol --rpc-url gnosis \
  --ledger --sender "$DEPLOYER" \
  --broadcast --slow --verify
```

With a Trezor use `--trezor` instead of `--ledger`. If the account is not the first one on the
device, add `--mnemonic-indexes <n>` (or `--hd-paths "<path>"`). `--slow` sends each transaction
only after the previous one is confirmed. Confirm each transaction on the device.

The script prints the chain id, the four addresses and a lower bound of the deploy block, and writes
`deployments/100.json`:

```json
{ "chainId": 100, "deployBlock": <n>, "dataSpaceRegistry": "0x…", "dataSpaceDao": "0x…",
  "credentialRegistry": "0x…", "dataRegistry": "0x…" }
```

Check it against the broadcast receipts (Foundry writes them to
`broadcast/Deploy.s.sol/100/run-latest.json`, gitignored):

```sh
jq -r '.receipts[] | "\(.contractAddress) \(.blockNumber)"' broadcast/Deploy.s.sol/100/run-latest.json
cast to-dec <blockNumber of the first receipt>
```

Use the block of the first receipt (the `DataSpaceRegistry` creation) as `deployBlock`; correct
`deployments/100.json` if it differs. Commit `deployments/100.json` (production records are
committed; only local and test files are gitignored).

If a transaction failed midway, resume with the same command plus `--resume` instead of deploying
again.

## 4. Verify the sources

`--verify` above verifies all four through the explorer configured for chain 100. If it was left out
or failed, verify each one by hand (or add `--watch` to wait for the result):

```sh
REG=<dataSpaceRegistry>; DAO=<dataSpaceDao>; CR=<credentialRegistry>; DR=<dataRegistry>

forge verify-contract "$REG" src/DataSpaceRegistry.sol:DataSpaceRegistry --chain 100 \
  --constructor-args "$(cast abi-encode 'constructor(address)' "$OWNER")"

forge verify-contract "$DAO" src/DataSpaceDao.sol:DataSpaceDao --chain 100 \
  --constructor-args "$(cast abi-encode 'constructor(string,string,address,address,uint256,uint64,uint64,uint16,uint64)' \
    'EMPOWER-X DAO' 'EMPX-DAO' "$REG" "$OWNER" 1 10 31536000 0 86400)"

forge verify-contract "$CR" src/GaiaXCredentialRegistry.sol:GaiaXCredentialRegistry --chain 100
forge verify-contract "$DR" src/GaiaXDataRegistry.sol:GaiaXDataRegistry --chain 100
```

Use the values actually deployed if any `DAO_*` variable was set. `--guess-constructor-args` can
read them from the creation transaction instead. Without an explorer API key, the same commands work
with `--verifier blockscout --verifier-url https://gnosis.blockscout.com/api/` or `--verifier sourcify`.

Then check on the explorer that each address shows "verified" with the source from this repo.

## 5. Grant the roles from the Safe (H5)

The Safe (owner of both contracts) must:
1. `DataSpaceRegistry.setDao(<dataSpaceDao>)` (one time only; approvals mint the DAO token, so they
   fail until this is done);
2. `DataSpaceRegistry.configureSpace(...)` for `empower-x`: authority, agreement hash, enabled;
3. `DataSpaceRegistry.configureSpace(...)` for `regenag-x`: same authority, hash of Josep's inline
   text, **disabled** until a published agreement exists (D17).

Build the Safe Transaction Builder batch from the deployment record:

```sh
SAFE="$OWNER" AUTHORITY=<authority address> AUTHORITY_DID=did:web:<authority domain>:.well-known:danube:<org>:<sub> \
  node script/safe/fill-safe-batch.mjs 100
# writes deployments/safe-h5-100.json (3 transactions)
```

It fills `script/safe/h5-setup.template.json` (do not hand-edit the output; change the template or
the inputs). The REGENAG-X hash comes from `../src/generated/agreements.json` unless
`REGENAG_X_AGREEMENT_SHA256=0x…` is set. With the J9 default the authority is the Safe itself
(`AUTHORITY="$OWNER"`).

The batch, as the Safe will show it:

| # | To | Function | Arguments |
|---|---|---|---|
| 1 | `DataSpaceRegistry` | `setDao(address dao_)` | `dao_` = `DataSpaceDao` |
| 2 | `DataSpaceRegistry` | `configureSpace(bytes32,address,bytes32,string,uint8,string,bool)` | `spaceId` = `0x656d706f7765722d78` + zeros (`"empower-x"`), `authority` = `AUTHORITY`, `agreementSha256` = `0xb9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72`, `agreementUri` = `/agreements/Participation_Agreement_EMPOWER-X_EN.docx`, `mode` = `0` (Authority), `authorityDid` = `AUTHORITY_DID`, `enabled` = `true` |
| 3 | `DataSpaceRegistry` | same | `spaceId` = `0x726567656e61672d78` + zeros (`"regenag-x"`), `authority` = `AUTHORITY`, `agreementSha256` = `0x6af414ac185999a9c7ee03ca0c1ef048608e06a6fdef1c19aae3678dec882781` (today's `agreements.json`), `agreementUri` = `inline:regenag-x`, `mode` = `0`, `authorityDid` = `AUTHORITY_DID`, `enabled` = `false` |

Each entry of the JSON has this shape (Transaction Builder format, `data: null` plus
`contractMethod` and `contractInputsValues`):

```json
{
  "to": "<DataSpaceRegistry>",
  "value": "0",
  "data": null,
  "contractMethod": {
    "inputs": [{ "internalType": "address", "name": "dao_", "type": "address" }],
    "name": "setDao",
    "payable": false
  },
  "contractInputsValues": { "dao_": "<DataSpaceDao>" }
}
```

In the Safe: Apps → Transaction Builder → drag in `deployments/safe-h5-100.json` → check every value
against the table → create the batch → collect the signatures → execute. Commit
`deployments/safe-h5-100.json` next to `deployments/100.json`.

Later changes go through the Safe the same way (one `configureSpace` per change): a new agreement
version (H12: new hash after `npm run pin-agreements`), another authority, enabling REGENAG-X, or Dao
admission mode (`mode` = `1` with `authorityDid` = `""`; the contract refuses Dao mode with an
authority DID). Optional, J6: `DataSpaceDao.setTransfersEnabled(false)` makes the DAO token
non-transferable. Day-to-day approvals by a Safe authority use the app's "Download Safe transaction"
button on the Data Spaces governance tab, which saves the same kind of JSON.

Check the result on chain (any Gnosis RPC):

```sh
cast call "$REG" "owner()(address)" --rpc-url "$GNOSIS_RPC_URL"              # the Safe
cast call "$REG" "dao()(address)" --rpc-url "$GNOSIS_RPC_URL"                # DataSpaceDao
cast call "$DAO" "registry()(address)" --rpc-url "$GNOSIS_RPC_URL"           # DataSpaceRegistry
cast call "$REG" "getSpace(bytes32)((address,bytes32,string,uint8,bool,string))" \
  "$(cast format-bytes32-string empower-x)" --rpc-url "$GNOSIS_RPC_URL"
cast call "$REG" "getSpace(bytes32)((address,bytes32,string,uint8,bool,string))" \
  "$(cast format-bytes32-string regenag-x)" --rpc-url "$GNOSIS_RPC_URL"
```

## 6. Put the addresses where `/signerapp/api/config` serves them

The app reads every contract address from `GET /signerapp/api/config` (`chains.100.contracts` and
`chains.100.deployBlock`); there is nothing to paste in the app. Use checksummed addresses
(`cast to-check-sum-address <addr>`): the app refuses a wrong checksum.

**Option A, in the repo (preferred):** edit `website/signerapp-api/config.d/chains.json`:

```json
"deployBlock": <n>,
"contracts": {
  "credentialsStorage": "0x0289b43Ca55247BE0DB4205F0dF20EE628357617",
  "dataSpaceRegistry": "<dataSpaceRegistry>",
  "dataSpaceDao": "<dataSpaceDao>",
  "credentialRegistry": "<credentialRegistry>",
  "dataRegistry": "<dataRegistry>",
  "usdc": "0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83"
}
```

then, from `signerapp/`:

```sh
npm run contracts:gen      # rewrites website/signerapp-api/rpc-allowlist.json and src/generated/selectors.json
npm run contracts:check    # "up to date"
node --test test/f6-bindings.test.mjs
```

commit, rebuild the image and redeploy (H15).

**Option B, without a rebuild:** the Portainer volume file `/srv/signerapp-config/override.json`
(read-only mount). It may contain only `chains.<id>.contracts.*`, `chains.<id>.deployBlock` and
`features.*`; any other key makes every endpoint answer 500 (`lib-config.php`):

```json
{ "chains": { "100": {
  "deployBlock": <n>,
  "contracts": { "dataSpaceRegistry": "0x…", "dataSpaceDao": "0x…",
                 "credentialRegistry": "0x…", "dataRegistry": "0x…" } } } }
```

The rpc relay allows these addresses without a new allowlist (`byConfigKey` in `rpc-allowlist.json`).
Move the values into `chains.json` (option A) at the next release.

Check (G-CONFIG):

```sh
curl -s https://<site>/signerapp/api/config | jq '.chains["100"].contracts, .chains["100"].deployBlock'
```

Then open the app: DAO, Data Spaces, Smart Contract and Keys must no longer say "contract not
configured".

## 7. Josep's old CredentialsStorage (H1, H3)

`0x0289b43Ca55247BE0DB4205F0dF20EE628357617` on Gnosis holds what Josep's original app (commit
`b4290ec`) stored with `setKey` and `setPem`. That app encrypted with an AES key derived from the
wallet signature of "Hello Gaia-x" (`encType` `AES-256-GCM`), the same scalar as the Gaia-X key and
the "child wallet" (J1). Such records must be treated as public. Read-only checks, no key needed:

```sh
export GNOSIS_RPC_URL=<a Gnosis RPC URL>
C=0x0289b43Ca55247BE0DB4205F0dF20EE628357617
ADDR=0x91b7377A3Dd7931Ad4757B60d7E859954B939E85   # Josep's address in b4290ec (DaoGovernanceView, AppContext)

cast call $C "getKey(address)(string,string,string)" $ADDR --rpc-url "$GNOSIS_RPC_URL"   # keyData, encType, keyType
cast call $C "getPem(address)(string,string,string)" $ADDR --rpc-url "$GNOSIS_RPC_URL"   # pemData, encType, did
cast code $C --rpc-url "$GNOSIS_RPC_URL"                                                  # non-empty: the contract exists
```

Repeat for every other address Josep (or anyone) used with his app. The contract emits no events, so
find them in the explorer's transaction list of `$C`: method `setKey` (selector `0x5bbd7185`) or
`setPem` (`0x19dcf48b`), column "From".

What to do with the result:
- `getKey` with non-empty `keyData` and `encType` `AES-256-GCM`: the wrapped key is exposed. Revoke
  and re-issue that certificate, and move any funds out of the old derived "child wallet". Clearing
  the record (`setKey("", "", "")` from the same address) does not remove it from chain history.
- `getPem` with `encType` `AES-256-GCM`: the certificate chain and DID, encrypted the same way. They
  are public data anyway; the new app reads `getPem` only for `PLAIN` records and offers them as a
  suggestion.
- `encType` `ZX-RC-SCRYPT-A256GCM-v2`: a backup made by the restored app (recovery-code envelope); fine.
- All three strings empty: nothing stored.

The new app never decrypts `AES-256-GCM` records; it shows "treat as exposed" (N-K5).

**H3, source of the old contract.** Check on Gnosisscan or Blockscout whether `$C` shows a verified
source. If not, `src/CredentialsStorage.sol` is Josep's source taken from `b4290ec` `KeysView.jsx`,
but the compiler version and settings he deployed with are unknown (`pragma ^0.8.20`). Try
`forge verify-contract $C src/CredentialsStorage.sol:CredentialsStorage --chain 100 --compiler-version <v> [--num-of-optimizations <n>]`
with the settings he used, or compare `cast code $C` with `forge inspect CredentialsStorage deployedBytecode`
(the trailing metadata differs between builds). If the source cannot be verified, record that; the
app does not show a "source not verified" notice today.
