# sector0cyber-site

The site at [sector0cyber.com](https://sector0cyber.com), served by GitHub Pages from `main`.

The homepage is plain HTML and CSS, with no build step and no JavaScript.

- `index.html` holds the text and links. Each account appears twice: once on the disk and once in the list under it.
- `style.css` holds the look, for both pages.
- `og.png` is the picture that shows when someone shares the link.
- `fonts/` holds Chakra Petch and JetBrains Mono, both under the SIL Open Font License.

## Business card

`card/` is the digital business card at [sector0cyber.com/card](https://sector0cyber.com/card/). It is plain HTML and CSS, with no JavaScript.

- `card/index.html` holds the links and `card/card.css` holds the look.
- `card/jessie-parker.vcf` is the file behind the Save contact button. Change it too when the name, title or email changes.
- `card/og.png` is the picture that shows when someone shares the card.

## Browser tools

`tools/` is the page at [sector0cyber.com/tools](https://sector0cyber.com/tools/). It lists the indicators in a report, defangs and refangs links, and runs Sigma rules over Windows event logs, all in the visitor's browser.

- `tools/index.html`, `tools.css` and `tools.js` are the page. Edit them directly.
- `tools/text-engine.js` and `tools/log-engine.js` are built files. Their source is in `blood/`.
- `tools/licenses.txt` covers the open source code built into the engines.
- `blood/` holds the engines, written in [Blood](https://blood-lang.org), with their tests, the starter rules and the sample log. After a change there, run `blood/build.sh`. It needs Blood 0.0.25, Clang 16 or newer, `wasm-ld` and Node.

The page's security policy sets `connect-src 'none'`, so no script on it can open a connection. That is why the engines arrive as scripts instead of being fetched. Keep it that way: the page tells visitors to check.

## Rusty Key

`rusty-key/` is the page at [sector0cyber.com/rusty-key](https://sector0cyber.com/rusty-key/). It finds accounts that are easier to reset than to log in to.

- Everything except `og.png` is copied from `web/` in the [rusty-key](https://github.com/jp101216/rusty-key) repo. Make changes there, run `web/build.sh`, then copy the files here.
- It uses the fonts in `fonts/`, and the same `connect-src 'none'` policy as the browser tools. Work is saved in the visitor's own browser.
