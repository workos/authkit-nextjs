# Changelog

## [4.7.0](https://github.com/workos/authkit-nextjs/compare/v4.6.4...v4.7.0) (2026-12-12)


### Features

* upgrade jose to v6 ([#537](https://github.com/workos/authkit-nextjs/issues/537)) ([2573ad4](https://github.com/workos/authkit-nextjs/commit/2573ad41952e4e85b74f3c19e39867a8bfdd0c08))


### Bug Fixes

* accept any JWT algorithm the JWKS can verify ([#536](https://github.com/workos/authkit-nextjs/issues/536)) ([9182466](https://github.com/workos/authkit-nextjs/commit/91824667ca64246374fd1defed3e46c6806d849e))
* decode JWT claims as UTF-8 in useTokenClaims ([#528](https://github.com/workos/authkit-nextjs/issues/528)) ([eef4862](https://github.com/workos/authkit-nextjs/commit/eef486205d40b36b7de664c77a8bec81b17bd700))

## [4.6.4](https://github.com/workos/authkit-nextjs/compare/v4.6.3...v4.6.4) (2026-11-30)


### Bug Fixes

* enforce explicit JWT algorithm allowlist ([#532](https://github.com/workos/authkit-nextjs/issues/532)) ([a36843d](https://github.com/workos/authkit-nextjs/commit/a36843d8545a4e90bc826168b9d5b288b6410ffa))
* **session:** Reject non-user access tokens in session cookies ([#514](https://github.com/workos/authkit-nextjs/issues/514)) ([6dd859e](https://github.com/workos/authkit-nextjs/commit/6dd859eb4aa53a7bb10d8bd14e0c21980dce2267))

## [4.6.3](https://github.com/workos/authkit-nextjs/compare/v4.6.2...v4.6.3) (2026-11-04)


### Bug Fixes

* don't follow redirects on WorkOS API requests ([#511](https://github.com/workos/authkit-nextjs/issues/511)) ([afdb10e](https://github.com/workos/authkit-nextjs/commit/afdb10e14a6e5e56b1b75985477be1df754e4cec))
* secure session cookie behind proxies ([#508](https://github.com/workos/authkit-nextjs/issues/508)) ([eda5f8b](https://github.com/workos/authkit-nextjs/commit/eda5f8bc6a8ab71b033e5dcb77984805f07bc405))

## [4.6.2](https://github.com/workos/authkit-nextjs/compare/v4.6.1...v4.6.2) (2026-10-26)


### Bug Fixes

* cap PKCE verifier cookies written by getSignInUrl/getSignUpUrl ([#505](https://github.com/workos/authkit-nextjs/issues/505)) ([89ba7d6](https://github.com/workos/authkit-nextjs/commit/89ba7d67ac8b2d2b301ba99d02972621627b62bc))

## [4.6.1](https://github.com/workos/authkit-nextjs/compare/v4.6.0...v4.6.1) (2026-10-26)


### Bug Fixes

* derive session cookie Secure flag from the browser-facing origin ([#493](https://github.com/workos/authkit-nextjs/issues/493)) ([7e7d53e](https://github.com/workos/authkit-nextjs/commit/7e7d53ec28bf31433655ae08d26fa3c1202030c3))

## [4.6.0](https://github.com/workos/authkit-nextjs/compare/v4.5.0...v4.6.0) (2026-10-23)


### Features

* support @workos-inc/node v12 ([#503](https://github.com/workos/authkit-nextjs/issues/503)) ([0719e79](https://github.com/workos/authkit-nextjs/commit/0719e79b9e9a12ccca3d910ae60a07088bfa76b1))

## [4.5.0](https://github.com/workos/authkit-nextjs/compare/v4.4.0...v4.5.0) (2026-10-20)


### Features

* support keyless PKCE public clients ([#495](https://github.com/workos/authkit-nextjs/issues/495)) ([fbaf4b2](https://github.com/workos/authkit-nextjs/commit/fbaf4b28d7cf2fd73cf30cb879395b665a94c723))


### Bug Fixes

* enforce WORKOS_ISSUER across all session flows ([#498](https://github.com/workos/authkit-nextjs/issues/498)) ([f96398e](https://github.com/workos/authkit-nextjs/commit/f96398e52f0011cfd302c59b57600cb61c01fbe2))
* recover session id from cookie in signOut when withAuth resolves without a session ([#496](https://github.com/workos/authkit-nextjs/issues/496)) ([b0de210](https://github.com/workos/authkit-nextjs/commit/b0de210e9a4841f313cd39870b8dd31aec86f3ac))
* start page authentication in the callback route ([#482](https://github.com/workos/authkit-nextjs/issues/482)) ([13938be](https://github.com/workos/authkit-nextjs/commit/13938bea1f7bb15e48e637dfee140b4a54f3c9fb))

## [4.4.0](https://github.com/workos/authkit-nextjs/compare/v4.3.2...v4.4.0) (2026-09-30)


### Features

* Add optional WORKOS_ISSUER access token issuer validation ([#476](https://github.com/workos/authkit-nextjs/issues/476)) ([df58a23](https://github.com/workos/authkit-nextjs/commit/df58a23f556ca0f9a1bc88a698034bcc8e13b1d0))


### Bug Fixes

* keep access token refresh scheduling active ([#489](https://github.com/workos/authkit-nextjs/issues/489)) ([93f7b3b](https://github.com/workos/authkit-nextjs/commit/93f7b3b973de02c47893d87d2c945e6cedcec780))

## [4.3.2](https://github.com/workos/authkit-nextjs/compare/v4.3.1...v4.3.2) (2026-09-15)


### Bug Fixes

* clear session cookies when onSuccess fails ([#335](https://github.com/workos/authkit-nextjs/issues/335)) ([539c897](https://github.com/workos/authkit-nextjs/commit/539c897efdedb1a035d083143f830b45bf705490))
* defer initial token refresh until first subscriber ([#467](https://github.com/workos/authkit-nextjs/issues/467)) ([587c5d7](https://github.com/workos/authkit-nextjs/commit/587c5d767e61902c08cd18933b8797f4517ef5ab))

## [4.3.1](https://github.com/workos/authkit-nextjs/compare/v4.3.0...v4.3.1) (2026-07-30)


### Bug Fixes

* Preserve session on transient refresh failures ([#461](https://github.com/workos/authkit-nextjs/issues/461)) ([07b8dfa](https://github.com/workos/authkit-nextjs/commit/07b8dfac63321d2a5f7fdacd033d02728c099ebe))

## [4.3.0](https://github.com/workos/authkit-nextjs/compare/v4.2.0...v4.3.0) (2026-07-22)


### Features

* add CallbackError with request attribution ([#455](https://github.com/workos/authkit-nextjs/issues/455)) ([0dd39fe](https://github.com/workos/authkit-nextjs/commit/0dd39fe0022858d640082e2b651aa1fd94b6a0a4))


### Bug Fixes

* prevent session helpers from being exposed as Server Actions ([#454](https://github.com/workos/authkit-nextjs/issues/454)) ([0ae2672](https://github.com/workos/authkit-nextjs/commit/0ae2672874e0225472b70a6649484238afd90da7))
* proactively refresh near-expiry access tokens in the proxy middleware ([#453](https://github.com/workos/authkit-nextjs/issues/453)) ([55da9cb](https://github.com/workos/authkit-nextjs/commit/55da9cb0a1a3c2697336e6bd140b532f2abf159f))

## [4.2.0](https://github.com/workos/authkit-nextjs/compare/v4.1.4...v4.2.0) (2026-06-30)


### Features

* add recent-auth checking (checkRecentAuth + useRecentAuth) and maxAge step-up ([#446](https://github.com/workos/authkit-nextjs/issues/446)) ([34f92ac](https://github.com/workos/authkit-nextjs/commit/34f92acb281cf27510a7027d04c60e9f10083407))

## [4.1.4](https://github.com/workos/authkit-nextjs/compare/v4.1.3...v4.1.4) (2026-06-25)


### Bug Fixes

* **deps:** move @workos-inc/node to peerDependencies ([#423](https://github.com/workos/authkit-nextjs/issues/423)) ([18163d7](https://github.com/workos/authkit-nextjs/commit/18163d794db3efc1c7ff59339a1b00485e4b2056))

## [4.1.3](https://github.com/workos/authkit-nextjs/compare/v4.1.2...v4.1.3) (2026-06-24)


### Bug Fixes

* prevent cross-organization disclosure in getOrganizationAction ([#443](https://github.com/workos/authkit-nextjs/issues/443)) ([6b2ea66](https://github.com/workos/authkit-nextjs/commit/6b2ea661e0ba61f872330d8a61633ca532ac0d3f))

## [4.1.2](https://github.com/workos/authkit-nextjs/compare/v4.1.1...v4.1.2) (2026-06-24)


### Bug Fixes

* Improve auth cookie missing error message ([#440](https://github.com/workos/authkit-nextjs/issues/440)) ([39af2bb](https://github.com/workos/authkit-nextjs/commit/39af2bb2cbe1af4e3c0d542c62ac3c00c61ecc88))

## [4.1.1](https://github.com/workos/authkit-nextjs/compare/v4.1.0...v4.1.1) (2026-05-27)


### Bug Fixes

* defer PKCE cookie write until AuthKit redirect ([#432](https://github.com/workos/authkit-nextjs/issues/432)) ([4f63d2f](https://github.com/workos/authkit-nextjs/commit/4f63d2f35f0ef1a07888a34e8872278881d0405a))

## [4.1.0](https://github.com/workos/authkit-nextjs/compare/v4.0.1...v4.1.0) (2026-05-15)


### Features

* Add feature flags runtime client helper ([#428](https://github.com/workos/authkit-nextjs/issues/428)) ([be6b932](https://github.com/workos/authkit-nextjs/commit/be6b9328dd75327211dcfc5be89c77b48bd18bd3))

## [4.0.1](https://github.com/workos/authkit-nextjs/compare/v4.0.0...v4.0.1) (2026-04-23)


### Bug Fixes

* persist authenticationMethod in sealed session cookie ([#410](https://github.com/workos/authkit-nextjs/issues/410)) ([a8f7def](https://github.com/workos/authkit-nextjs/commit/a8f7def7cf3cbbb38dd1805e8da82a4b10bdf1d9))

## [4.0.0](https://github.com/workos/authkit-nextjs/compare/v3.0.1...v4.0.0) (2026-04-23)


### ⚠ BREAKING CHANGES

* Upgrade @workos-inc/node to v9 ([#407](https://github.com/workos/authkit-nextjs/issues/407))
* set minimum Node.js version to 22.11.0 ([#408](https://github.com/workos/authkit-nextjs/issues/408))

### Miscellaneous Chores

* set minimum Node.js version to 22.11.0 ([#408](https://github.com/workos/authkit-nextjs/issues/408)) ([c394669](https://github.com/workos/authkit-nextjs/commit/c3946698b6a7f369becce8ac9bba83fe7540300b))
* Upgrade @workos-inc/node to v9 ([#407](https://github.com/workos/authkit-nextjs/issues/407)) ([0183951](https://github.com/workos/authkit-nextjs/commit/0183951e281146e973fd4a9884162b008a3dd38d))

## [3.0.1](https://github.com/workos/authkit-nextjs/compare/v3.0.0...v3.0.1) (2026-04-20)


### Bug Fixes

* isolate concurrent PKCE flows to prevent cookie clobbering ([#403](https://github.com/workos/authkit-nextjs/issues/403)) ([3740a83](https://github.com/workos/authkit-nextjs/commit/3740a835df8b51027e8d5bf5011a3877c8648cec))
* set PKCE cookie in ensureSignedIn server action flow ([#406](https://github.com/workos/authkit-nextjs/issues/406)) ([a55bb64](https://github.com/workos/authkit-nextjs/commit/a55bb6467942042325d3015ea735ebd4fa7912d5))

## [3.0.0](https://github.com/workos/authkit-nextjs/compare/v2.17.0...v3.0.0) (2026-03-25)


### ⚠ BREAKING CHANGES

* add OAuth state verification on callback to prevent CSRF attacks ([#388](https://github.com/workos/authkit-nextjs/issues/388))

### Features

* add OAuth state verification on callback to prevent CSRF attacks ([#388](https://github.com/workos/authkit-nextjs/issues/388)) ([ebef6e7](https://github.com/workos/authkit-nextjs/commit/ebef6e7b51556bf08b1714e2d3f5765a59d9c7f0))
* **middleware:** add authkitProxy and handleAuthkitProxy aliases for proxy.ts ([#384](https://github.com/workos/authkit-nextjs/issues/384)) ([4c3f27b](https://github.com/workos/authkit-nextjs/commit/4c3f27b40c9a4ea295ef002dd0a2c32b9740f1ae))


### Bug Fixes

* **actions:** catch TokenRefreshError in refreshAccessTokenAction to prevent 500s ([#383](https://github.com/workos/authkit-nextjs/issues/383)) ([5c46c39](https://github.com/workos/authkit-nextjs/commit/5c46c394fe00b9552665b51ca42b23d00416c704))
* **auth:** return signInUrl from server actions to avoid CORS errors ([#386](https://github.com/workos/authkit-nextjs/issues/386)) ([7d52400](https://github.com/workos/authkit-nextjs/commit/7d52400b8e62bc9d1a4f40b3400ae7586e511098))
* harden PKCE/CSRF for v3.0.0 release ([#398](https://github.com/workos/authkit-nextjs/issues/398)) ([8054829](https://github.com/workos/authkit-nextjs/commit/80548297ac45f15f0774b84e5981b80009412b8b))

## [2.17.0](https://github.com/workos/authkit-nextjs/compare/v2.16.1...v2.17.0) (2026-03-13)


### Features

* Automatically pass claim nonce for unclaimed environments ([#389](https://github.com/workos/authkit-nextjs/issues/389)) ([67dfc92](https://github.com/workos/authkit-nextjs/commit/67dfc921660e1b87e202472a18fa5e5868352275))

## [2.16.1](https://github.com/workos/authkit-nextjs/compare/v2.16.0...v2.16.1) (2026-03-13)


### Bug Fixes

* make PKCE opt-in to avoid breaking custom middleware proxies ([#392](https://github.com/workos/authkit-nextjs/issues/392)) ([9e09fcb](https://github.com/workos/authkit-nextjs/commit/9e09fcb85f16c73f3ed3bc00e2799fadc685feca))

## [2.16.0](https://github.com/workos/authkit-nextjs/compare/v2.15.0...v2.16.0) (2026-03-11)


### Features

* add PKCE support for OAuth 2.1 compliance ([#374](https://github.com/workos/authkit-nextjs/issues/374)) ([de01c7f](https://github.com/workos/authkit-nextjs/commit/de01c7fde33b6d0b65024741a5ba3c492686ec4a))


### Bug Fixes

* improve compatibility with non-Next.js environments ([#378](https://github.com/workos/authkit-nextjs/issues/378)) ([734311a](https://github.com/workos/authkit-nextjs/commit/734311a827a42502d6d2d7897ddbbdfd2d5e3b94))
* resolve Dependabot security alerts ([#380](https://github.com/workos/authkit-nextjs/issues/380)) ([519dccf](https://github.com/workos/authkit-nextjs/commit/519dccff6c76a6d7feb23dabe40e95405406b9f7))

## [2.15.0](https://github.com/workos/authkit-nextjs/compare/v2.14.0...v2.15.0) (2026-02-25)


### Features

* Add `returnTo` option to `getSignInUrl` and `getSignUpUrl ` functions ([#375](https://github.com/workos/authkit-nextjs/issues/375)) ([fc75708](https://github.com/workos/authkit-nextjs/commit/fc7570897068a082f657a60261f5c51d63f1faa5))
