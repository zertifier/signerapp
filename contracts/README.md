# SignerApp contracts (Foundry)

§5 of `../docs/RESTORE-SPEC.md`. Solidity 0.8.24, `forge` ≥ 1.0 (human step H0).

| Source | What |
|---|---|
| `src/CredentialsStorage.sol` | Josep's contract, verbatim from `b4290ec` `KeysView.jsx`; already deployed at `0x0289b43Ca55247BE0DB4205F0dF20EE628357617` (Gnosis), kept for the ABI and tests, not redeployed |
| `src/GaiaXCredentialRegistry.sol`, `src/GaiaXDataRegistry.sol` | Josep's contracts, verbatim from `b4290ec` `SmartContractView.jsx`; the only change is the caps (batch ≤ 50, CID ≤ 512 B, data ≤ 8 KiB), each line marked `// cap (RESTORE-SPEC §5.1)` |
| `src/DataSpaceRegistry.sol` | adhesion requests and decisions; JWTs in events (§5.2) |
| `src/DataSpaceDao.sol` | membership token, proposals, votes; in Dao-mode spaces, Admission (kind 1) and Removal (kind 2) proposals executed into the registry (§5.3): at least `MIN_DECISION_DURATION` (deploy default 1 day), one open per request / member, an Admission nobody voted on leaves the request Pending |

Vendored libraries (`forge install --no-git`, pruned to sources and licences):

| Library | Version | Commit |
|---|---|---|
| `lib/openzeppelin-contracts` | 5.1.0 | `69c8def5f222ff96f2b5beff05dfba996368aa79` |
| `lib/forge-std` (tests and scripts only) | 1.9.7 | `77041d2ce690e692d6e03cc812b57d1ddaa4d505` |

Commands (from this directory):

```sh
forge build && forge test -vvv && forge coverage --report summary --no-match-coverage "test|script"
node script/gen-allowlist.mjs          # after any ABI or address change: ABIs, selectors.json, rpc-allowlist.json
slither .                              # H0: not run in wave 1 (slither not installed)
```

Deployment: `script/Deploy.s.sol` (H4, hardware wallet, `OWNER=<Safe>`), then
`node script/safe/fill-safe-batch.mjs` writes the Safe Transaction Builder batch for H5 (`setDao`,
`configureSpace` ×2). `script/DeployLocal.s.sol` is for a fresh anvil only (chain 31337, or chain 100
below block 100 000; harness `HARNESS_ANVIL=1`, `F6_ANVIL=1 node --test test/f6-anvil.test.mjs` from
the repository root); it seeds REGENAG-X with the hash in `../src/generated/agreements.json` and a 10 s
decision minimum (`DAO_MIN_DECISION_DURATION`).

Trust: the registry owner (the Safe) can configure any space with an authority it controls and so
approve, and mint DAO tokens for, any address; it is trusted, not bounded by the contract (J9).
