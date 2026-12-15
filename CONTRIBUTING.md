# Contributing to OpenShelf

Accessibility feedback, clear bug reports and code changes are welcome. Tell us what you were trying to do, what happened, and what would have helped. For a keyboard or screen reader issue, include the action, the focused control and the assistive technology you used if you are comfortable sharing it. No medical information is needed.

For playback issues, include the operating system, package type, OpenShelf version, chapter number and a public link to the recording. Say whether the chapter was streaming or downloaded. Leave out library files, private listening history, local URLs and account information. Use [private reporting](SECURITY.md) for security issues.

## Development

1. Follow the [setup instructions](README.md#build-from-source) and create a branch.
2. Keep playback controls reachable by keyboard. Check focus, readable labels and text clipping at the minimum window size. Cover fixes should refer to the specific recording. Review [provider contracts](docs/api-contracts.md) before changing metadata or network behavior.
3. Add a focused test for a behavior change. Avoid live network traffic in unit tests.
4. Run the checks below. Describe the platforms and input methods you actually tested in the pull request.

```sh
npm ci
npm run format:check
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --manifest-path src-tauri/Cargo.toml --locked
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
```

The optional native smoke test changes its test library. Read the [validation notes](docs/native-validation.md) before using it. Keep generated media, private screenshots, build folders and downloads out of Git.
