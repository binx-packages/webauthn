# webauthn

Passkeys for [BinX](https://binx-lang.org): the server's side of [Web Authentication](https://www.w3.org/TR/webauthn-3/) (WebAuthn, levels 2 and 3), called the relying party. People sign in with a fingerprint, a face, a PIN or a security key, and there's no password to steal.

```binx
import webauthn

let site = webauthn.Site(id: "shop.example", name: "Montreal Shop", origins: ["https://shop.example"])

// Registering: two requests from the page.
let begin = site.register(webauthn.User(id: user_id, name: "marie@shop.example"), [])
// keep begin.session, send begin.json()
let passkey = site.finish_registration(session, answer)
// store passkey

// Signing in: two more.
let start = site.sign_in(her_passkeys)
let done = site.finish_sign_in(session, answer, her_passkeys)
// store done.credential in place of the old one; done.user_id is signed in
```

- **Every check of the specification**: the challenge, the page (origin), the site (rp id), pages inside others, presence and verification, backup flags, the signature, the counter, whose passkey it is.
- **ES256, EdDSA (Ed25519) and RS256** keys, which is what passkeys use; and when you ask for them, ES384, ES512, RS384, RS512, PS256, PS384 and PS512.
- **Attestation**, when you must know the authenticator's model: `none`, `packed`, `fido-u2f`, `tpm`, `android-key`, `apple` and `compound`, checked against the makers' authorities you give.
- **Sign-in without a user name**, passkeys made without asking (conditional), related origins, keys from the older U2F.
- The specification's own examples pass, and 31,738 answers were compared with [go-webauthn](https://github.com/go-webauthn/webauthn).

It builds on [cbor](https://github.com/binx-packages/cbor), [x509](https://github.com/binx-packages/x509) and [jsonvalue](https://github.com/binx-packages/jsonvalue).

## Installing

```sh
binx add github.com/binx-packages/webauthn
```

## A whole site

`examples/shop.bx` and `examples/page.html` are a small site with accounts, in SQLite. `cd examples && binx run shop.bx`, then open http://localhost:28461 (browsers allow passkeys on `localhost` without HTTPS). The page's part is short:

```js
const options = await (await fetch("/register/begin", { method: "POST", body: name })).json();
const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
const credential = await navigator.credentials.create({ publicKey });
await fetch("/register/finish", { method: "POST", body: JSON.stringify(credential) });
```

For a sign-in: `parseRequestOptionsFromJSON` and `navigator.credentials.get`.

## What you must do

This package keeps nothing, so three things are yours:

1. **Keep `begin.session` on the server and delete it when the answer comes**, good or not: a challenge is for one answer. In SQL, `delete from ceremonies where token = ? returning data`. `json.encode` and `json.decode` keep it. The browser gets only a random name for it, in an `HttpOnly` cookie.
2. **Refuse a new passkey whose `id` someone already has**: make it a unique column.
3. **Add a passkey to an existing account only for its owner, signed in.**

Tell visitors only that it didn't work; the reason is for your log.

## Registering

`site.register(user, existing) -> Ceremony!`. `existing`: the passkeys they have, so that one device isn't registered twice.

| `User` | |
|---|---|
| `id` | 1 to 64 bytes that say nothing about the person: a random number, not an email address. Their devices keep it |
| `name` | What they sign in with |
| `display_name` | Their name; `name` when empty |

A `Ceremony` has `json()` for the page, `session` to keep, and `options`, a [jsonvalue](https://github.com/binx-packages/jsonvalue) tree to change before `json()`, for an extension say. `begin.session.conditional = true` is for a passkey made without asking (`mediation: "conditional"`), where no one needs to touch the device.

`site.finish_registration(session, answer) -> Credential!` checks the browser's answer and gives the passkey:

| `Credential` | |
|---|---|
| `id`, `user_id`, `public_key` | base64url text; `webauthn.from_text` gives the bytes, `webauthn.to_text` the text |
| `algorithm`, `sign_count` | |
| `transports`, `attachment` | How to reach it (`"usb"`, `"internal"`...) and where it is |
| `model` | The authenticator's model (its aaguid) |
| `user_verified`, `backup_eligible`, `backed_up` | A PIN, fingerprint or face was checked; it can be copied to other devices; it is |
| `discoverable` | The browser says it works without a user name |
| `attestation`, `attestation_type`, `attestation_trusted` | The format; `"none"`, `"self"`, `"basic"`, `"attca"`, `"anonca"` or `"compound"`; whether one of your `attestation_roots` signed it. Without that, the model is only a claim |

It holds nothing secret. `json.encode` and `json.decode` keep it, or give each field a column.

## Signing in

`site.sign_in(passkeys) -> Ceremony!` asks for one of the person's passkeys. With `[]`, the browser offers those it knows for this site and the person types no name.

`site.finish_sign_in(session, answer, passkeys) -> SignIn!` checks the answer. For a sign-in without a name, find the passkey first: `webauthn.credential_id(answer)` gives the id it claims.

| `SignIn` | |
|---|---|
| `credential` | Store it in place of the old one: the counter changed |
| `user_id` | Who it is |
| `user_verified` | A PIN, a fingerprint or a face was checked this time |
| `cloned` | The counter didn't grow (only with `clones: "report"`) |
| `extensions`, `authenticator_extensions` | What extensions gave: from the browser, which isn't signed, and from the authenticator, which is |

## The site's settings

| `Site` | Default | Meaning |
|---|---|---|
| `id` | | Your domain, `"shop.example"`. Passkeys belong to it for good |
| `name` | | Shown to the person |
| `origins` | | The pages that may use the passkeys, exactly as browsers write them: `"https://shop.example"`, `"http://localhost:3000"`. They must be on `id`, and `https` except on localhost |
| `related` | none | Pages on other domains, and apps (`"android:apk-key-hash:..."`). Serve `site.related_origins()` at `/.well-known/webauthn` |
| `cross_origin`, `top_origins` | `false`, none | Accept pages shown inside another site's, and which sites |
| `algorithms` | EdDSA, ES256, RS256 | Also `webauthn.ES384`, `ES512`, `RS384`, `RS512`, `PS256`, `PS384` and `PS512`; and `webauthn.ED25519`, `ESP256`, `ESP384` and `ESP512`, the newer numbers of EdDSA, ES256, ES384 and ES512 |
| `user_verification` | `"preferred"` | `"required"` when a passkey alone signs in; `"discouraged"` |
| `resident_key` | `"preferred"` | `"required"` for sign-ins without a name; `"discouraged"` |
| `attachment`, `hints` | any | `"platform"` or `"cross-platform"`; `"security-key"`, `"client-device"`, `"hybrid"` |
| `timeout_ms` | `300000` | How long the person has, and how long the session is good for; `0`: forever |
| `attestation` | `"none"` | `"direct"`, `"indirect"` or `"enterprise"` asks for proof of the model |
| `attestation_formats`, `attestation_roots`, `require_attestation` | all, none, `false` | Formats accepted; the makers' authorities (from the [x509](https://github.com/binx-packages/x509) package); refuse what they didn't sign |
| `android_software` | `false` | Accept Android keys kept by software alone |
| `allowed_models`, `refused_models` | all, none | By aaguid |
| `allow_synced` | `true` | Accept passkeys that can be copied to other devices |
| `clones` | `"refuse"` | When the counter doesn't grow: `"refuse"`, or `"report"` in `SignIn.cloned` |
| `app_id` | `""` | The app id of keys registered with the older U2F API |
| `max_answer` | `262144` | The longest answer read, in bytes |
| `now_ms` | now | The time, for tests |

`site.check()` checks them; `register` and `sign_in` call it.

## Failures

`Unauthorized`, or `Invalid` for the last two, with a field `"reason"`:

| Reason | |
|---|---|
| `session`, `expired` | The session is of the other ceremony, or too old |
| `type`, `challenge`, `origin`, `cross_origin` | The page: another ceremony, another challenge (a replay), another page, inside another site |
| `rp_id`, `flags`, `user_verification`, `signature`, `algorithm` | The authenticator: another site, no presence, no verification, not signed by this passkey |
| `credential`, `user` | An unknown passkey, or one that wasn't asked for; someone else's |
| `cloned` | The counter didn't grow: a copy of the passkey may exist |
| `attestation`, `untrusted`, `model`, `synced` | The proof doesn't hold; not signed by your roots; a model or a kind you don't accept |
| `malformed` | Not an answer at all |
| `settings` | Your settings are wrong |

## Tested against

- **The specification's 15 examples** (section 16): 14 are accepted, attestation chains included; the one with an Ed448 key is refused, as those can't be checked here.
- **go-webauthn 0.18.2**: 31,738 answers, made with random mistakes or by damaging the specification's. 30,121 got the same verdict. This package refuses 1,349 that go-webauthn accepts: points that aren't on the curve, keys written twice, `https://shop.example:443` for `https://shop.example`, answers that aren't UTF-8. It accepts 268 that go-webauthn refuses: go-webauthn knows Google's and Apple's roots and a list of TPM makers, where this package reports `attestation_trusted: false` until you give the roots, and it reads the old `tokenBinding`, which the specification no longer has.
- **Chrome**, without a window and with its virtual authenticator, on the example site: `node tools/browser_test.mjs`.
- Attacks, in the tests: other pages and sites, replays, altered signatures, someone else's passkey, wrong algorithms, forged proofs, every cut of the data.

Real authenticators (phones, security keys, Windows Hello) weren't tried.

## Speed

The same work in BinX and with go-webauthn 0.18.2, on the specification's examples: `binx bench` and `cd bench/go && go test -bench .`. The best of three runs on an Apple M1 that was busy with other work, so take them as rough.

| Benchmark, 100 times | BinX | BinX `--unchecked` | Go |
|---|---|---|---|
| finish a registration, no attestation | 13 ms | 8 ms | 1.4 ms |
| finish a registration, packed attestation | 22 ms | 21 ms | 9 ms |
| finish a sign-in, ES256 | 16 ms | 11 ms | 8 ms |
| finish a sign-in, RS256 | 28 ms | 28 ms | 16 ms |
| finish a sign-in, Ed25519 | 15 ms | 15 ms | 6 ms |
| begin a sign-in, 1000 times | 8 ms | 8 ms | 2 ms |

A sign-in takes a fraction of a millisecond.

## Not here

- **Ed448 and ML-DSA** keys, and attestations signed with SHA-1 (RS1), which older Windows TPMs use: `std/crypto` can't check them. They're refused.
- Apple's root certificate: give it in `attestation_roots`, as any maker's. Its authorities' P-384 signatures can be checked, but this wasn't tried with a real iPhone's answer.
- The FIDO Metadata Service: give the makers' certificates in `attestation_roots`. Revoked models aren't looked up.
- `android-safetynet`, which Google ended.

## License

Apache-2.0: see [LICENSE](LICENSE). The specification's examples: see [NOTICE](NOTICE).
