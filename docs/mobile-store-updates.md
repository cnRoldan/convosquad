# Store update prompts

The installed iPhone and Android builds read
`https://convosquad.com/mobile/update-policy.json` on a cold start and when
returning to the foreground. The policy ships disabled for both platforms.
Do not enable it as part of releasing 1.1.3. Clients older than the first
version containing the gate do not participate. The web app is unaffected.

## Operating the policy

The live file is `public/mobile/update-policy.json` in the production Netlify
deployment. A Deploy Preview does not change policy for any installed app.
The JSON contains no credentials or user data.

Example for an ordinary iOS update (Android remains disabled):

```json
{
  "schemaVersion": 1,
  "ios": { "storeReady": true, "latest": "1.1.4", "minimum": null, "minimumOS": "16.4" },
  "android": null
}
```

- `latest` and `minimum` are marketing versions (`major.minor.patch`).
  Use `minimum: null` for the dismissible notice; otherwise only versions
  strictly below the minimum are blocked. A release must have a new marketing
  version; this gate does not require build-only updates.
- `minimumOS` is the minimum OS supported by that store release. Use the iOS
  version or, on Android, the Android API level as a string (not the Android
  OS name/version). Devices below it are not prompted.
- Before setting `storeReady: true`, verify the **actual update** in each
  supported storefront and device channel. Never require a version still in
  review, limited to a testing channel or phased/staged on Google Play. Wait
  for full production availability. Be mindful that Apple and Google can
  publish on different days. The value is an operator assertion, not an
  on-device store lookup.
- Start with a dismissible prompt. Only raise `minimum` for a serious issue
  after checking an installed older production-like build on both platforms.
  The buttons open the listing in App Store or Google Play; they never
  install software automatically. Use an actual signed build to validate the
  store transition; a Netlify preview cannot exercise it.
- To stop either prompt, set that platform to `null` and publish the web
  policy. A blocked foreground app rechecks within a minute, or on resume.
  Offline, unreachable, malformed or timed-out policy responses leave the
  app usable. This is a UX control, not a server-side security boundary.

Device acceptance: with an eligible older installation test disabled,
dismissible, required, store open, return without updating, OS incompatible,
offline (including after a previous block), and global disable from the
server. Test normal sign-in and returning via Face ID. Also verify the latest
version opens without a prompt.
